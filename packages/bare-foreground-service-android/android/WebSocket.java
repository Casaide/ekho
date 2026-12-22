package bare.foreground.service.android;

import android.util.Base64;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

// The smallest WebSocket client the listener needs (RFC 6455): connect over
// TLS (wss) or plain TCP (ws), send text and pings, read text and pongs.
// Android has none of its own outside libraries, and the addon has no Gradle
// to bring one in.
final class WebSocket {
  interface Listener {
    void onText(String text);

    void onPong();
  }

  // Gift wraps are a few kilobytes; anything far bigger isn't for us.
  static final int MAX = 512 * 1024;

  private static final String GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
  private static final SecureRandom random = new SecureRandom();

  private final Socket socket;
  // The TCP socket under TLS: closing it too is what surely ends a read
  // blocked on another thread.
  private final Socket plain;
  private final InputStream in;
  private final OutputStream out;

  private WebSocket(Socket socket, Socket plain) throws IOException {
    this.socket = socket;
    this.plain = plain;
    this.in = new BufferedInputStream(socket.getInputStream());
    this.out = socket.getOutputStream();
  }

  static WebSocket open(String url, int timeout) throws IOException {
    URI uri = URI.create(url);
    boolean tls = "wss".equals(uri.getScheme());
    if (!tls && !"ws".equals(uri.getScheme())) throw new IOException("not a websocket: " + url);
    String host = uri.getHost();
    int port = uri.getPort() == -1 ? (tls ? 443 : 80) : uri.getPort();

    Socket plain = new Socket();
    Socket socket = plain;
    try {
      plain.connect(new InetSocketAddress(host, port), timeout);
      if (tls) {
        SSLSocket ssl =
            (SSLSocket)
                ((SSLSocketFactory) SSLSocketFactory.getDefault())
                    .createSocket(plain, host, port, true);
        socket = ssl;
        ssl.setSoTimeout(timeout);
        ssl.startHandshake();
        // A TLS socket alone doesn't check the name on the certificate.
        if (!HttpsURLConnection.getDefaultHostnameVerifier().verify(host, ssl.getSession())) {
          throw new IOException("certificate isn't for " + host);
        }
      }
    } catch (IOException e) {
      socket.close();
      plain.close();
      throw e;
    }
    socket.setSoTimeout(timeout);

    WebSocket ws = new WebSocket(socket, plain);
    try {
      ws.handshake(uri, host, port, tls);
    } catch (IOException e) {
      ws.close();
      throw e;
    }
    // Reads wait for as long as the relay is quiet: a dead connection is
    // found by a ping that gets no pong (Relay.ping).
    socket.setSoTimeout(0);
    return ws;
  }

  private void handshake(URI uri, String host, int port, boolean tls) throws IOException {
    byte[] nonce = new byte[16];
    random.nextBytes(nonce);
    String key = Base64.encodeToString(nonce, Base64.NO_WRAP);
    String path = uri.getRawPath() == null || uri.getRawPath().isEmpty() ? "/" : uri.getRawPath();
    if (uri.getRawQuery() != null) path += "?" + uri.getRawQuery();
    boolean usual = port == (tls ? 443 : 80);
    String request =
        "GET "
            + path
            + " HTTP/1.1\r\nHost: "
            + host
            + (usual ? "" : ":" + port)
            + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: "
            + key
            + "\r\nSec-WebSocket-Version: 13\r\n\r\n";
    out.write(request.getBytes(StandardCharsets.US_ASCII));
    out.flush();

    String status = line();
    if (!status.startsWith("HTTP/1.1 101")) throw new IOException("refused: " + status);
    String accept = null;
    for (String header = line(); !header.isEmpty(); header = line()) {
      int colon = header.indexOf(':');
      if (colon > 0 && header.substring(0, colon).trim().equalsIgnoreCase("sec-websocket-accept")) {
        accept = header.substring(colon + 1).trim();
      }
    }
    String expected;
    try {
      byte[] hash =
          MessageDigest.getInstance("SHA-1")
              .digest((key + GUID).getBytes(StandardCharsets.US_ASCII));
      expected = Base64.encodeToString(hash, Base64.NO_WRAP);
    } catch (Exception e) {
      throw new IOException(e);
    }
    if (!expected.equals(accept)) throw new IOException("not a websocket answer");
  }

  private String line() throws IOException {
    ByteArrayOutputStream buffer = new ByteArrayOutputStream();
    while (true) {
      int b = in.read();
      if (b == -1) throw new EOFException();
      if (b == '\n') break;
      if (b != '\r') buffer.write(b);
      if (buffer.size() > 8192) throw new IOException("header too long");
    }
    return new String(buffer.toByteArray(), StandardCharsets.US_ASCII);
  }

  void send(String text) throws IOException {
    frame(0x1, text.getBytes(StandardCharsets.UTF_8));
  }

  void ping() throws IOException {
    frame(0x9, new byte[0]);
  }

  // Frames from a client are masked, as the protocol asks.
  private synchronized void frame(int opcode, byte[] payload) throws IOException {
    ByteArrayOutputStream frame = new ByteArrayOutputStream(payload.length + 14);
    frame.write(0x80 | opcode);
    int n = payload.length;
    if (n < 126) {
      frame.write(0x80 | n);
    } else if (n < 65536) {
      frame.write(0x80 | 126);
      frame.write(n >>> 8);
      frame.write(n);
    } else {
      frame.write(0x80 | 127);
      for (int i = 7; i >= 0; i--) frame.write(i >= 4 ? 0 : n >>> (8 * i));
    }
    byte[] mask = new byte[4];
    random.nextBytes(mask);
    frame.write(mask, 0, 4);
    for (int i = 0; i < n; i++) frame.write(payload[i] ^ mask[i & 3]);
    out.write(frame.toByteArray());
    out.flush();
  }

  // Reads until the connection ends, which throws.
  void read(Listener listener) throws IOException {
    ByteArrayOutputStream message = new ByteArrayOutputStream();
    boolean text = false;
    while (true) {
      int first = next();
      int second = next();
      boolean fin = (first & 0x80) != 0;
      int opcode = first & 0x0f;
      long length = second & 0x7f;
      if (length == 126) {
        length = (next() << 8) | next();
      } else if (length == 127) {
        length = 0;
        for (int i = 0; i < 8; i++) length = (length << 8) | next();
      }
      if (length > MAX || length < 0) throw new IOException("frame too big");
      // Control frames (close, ping, pong) are short and whole, as the
      // protocol says: a relay sending others is broken or hostile.
      if (opcode >= 0x8 && (length > 125 || !fin)) throw new IOException("bad control frame");
      byte[] mask = null;
      if ((second & 0x80) != 0) {
        mask = new byte[4];
        fill(mask);
      }
      byte[] payload = new byte[(int) length];
      fill(payload);
      if (mask != null) for (int i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];

      switch (opcode) {
        case 0x8:
          throw new EOFException("closed by the relay");
        case 0x9:
          frame(0xA, payload);
          break;
        case 0xA:
          listener.onPong();
          break;
        case 0x1:
        case 0x2:
        case 0x0:
          if (opcode != 0x0) {
            message.reset();
            text = opcode == 0x1;
          }
          if (message.size() + payload.length > MAX) throw new IOException("message too big");
          message.write(payload, 0, payload.length);
          if (fin && text) listener.onText(new String(message.toByteArray(), StandardCharsets.UTF_8));
          if (fin) message.reset();
          break;
        default:
          throw new IOException("unknown frame " + opcode);
      }
    }
  }

  private int next() throws IOException {
    int b = in.read();
    if (b == -1) throw new EOFException();
    return b;
  }

  private void fill(byte[] bytes) throws IOException {
    int at = 0;
    while (at < bytes.length) {
      int n = in.read(bytes, at, bytes.length - at);
      if (n == -1) throw new EOFException();
      at += n;
    }
  }

  // The plain socket first: closing TLS first writes its goodbye, which
  // blocks on a peer that doesn't read, and this runs on a shared thread.
  void close() {
    try {
      plain.close();
    } catch (IOException e) {
      // Already gone.
    }
    try {
      socket.close();
    } catch (IOException e) {
      // Already gone.
    }
  }
}
