package bare.voice.android;

import android.app.Application;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.MediaRecorder;
import android.media.PlaybackParams;
import android.os.Handler;
import android.os.HandlerThread;

// Records voice notes to a file and plays them, one of either at a time.
//
// All of it happens on a thread of its own, as opening the microphone or a file
// can take a while; what's asked from JS while it goes on is only read. Nothing
// may be thrown there: it would end the app.
public class VoiceBridge {
  // What's told as it happens (`nativeOnEvent`).
  private static final int ENDED = 0;
  private static final int PLAYING_INTERRUPTED = 1;
  private static final int RECORDING_INTERRUPTED = 2;

  // As Bitchat's apps record: a voice is clear, and a minute is 150 KB.
  private static final int SAMPLES = 16000;
  private static final int BITS = 20000;
  // How often the microphone is asked how loud it was, in ms.
  private static final int EVERY = 50;
  // Context.RECEIVER_NOT_EXPORTED, API 33.
  private static final int NOT_EXPORTED = 4;

  private static final AudioAttributes SPEECH =
      new AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
          .build();

  private static Application app;
  private static AudioManager audio;
  private static Handler worker;

  private static MediaRecorder recorder;
  // The loudest since last asked.
  private static int loudest = 0;

  private static volatile MediaPlayer player;
  private static volatile float speed = 1;
  // Where the last one was, for when it can't be asked any more.
  private static volatile int at = 0;
  // What other apps' sound was quietened with, to be given back.
  private static AudioFocusRequest focus;

  static native void nativeOnDone(int id, boolean done);

  static native void nativeOnEvent(int event);

  public static void init(Application a) {
    app = a;
    audio = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
    HandlerThread thread = new HandlerThread("voice");
    thread.start();
    worker = new Handler(thread.getLooper());
  }

  // Each answers by `id`, once it's done or can't be.
  public static void record(int id, String file) {
    run(id, () -> startRecording(file));
  }

  public static void finish(int id) {
    run(id, VoiceBridge::stopRecording);
  }

  public static void play(int id, String file, int from, float fast) {
    speed = fast;
    at = from;
    run(id, () -> startPlaying(file, from));
  }

  public static void halt() {
    post(VoiceBridge::stopPlaying);
  }

  public static void setSpeed(float fast) {
    speed = fast;
    post(VoiceBridge::applySpeed);
  }

  // The loudest it was since last asked, 0 to 1.
  public static synchronized float level() {
    int was = loudest;
    loudest = 0;
    return was / 32768f;
  }

  // How far in it is, in ms.
  public static int at() {
    MediaPlayer now = player;
    if (now == null) return at;
    try {
      at = now.getCurrentPosition();
    } catch (RuntimeException e) {
      // Let go of just now.
    }
    return at;
  }

  private interface Work {
    void run() throws Exception;
  }

  private static void run(int id, Work work) {
    worker.post(
        () -> {
          boolean done = false;
          try {
            work.run();
            done = true;
          } catch (Throwable e) {
            android.util.Log.w("bare-voice", e);
          }
          nativeOnDone(id, done);
        });
  }

  private static void post(Runnable work) {
    worker.post(() -> safely(work));
  }

  private static void safely(Runnable work) {
    try {
      work.run();
    } catch (RuntimeException e) {
      android.util.Log.w("bare-voice", e);
    }
  }

  private static void startRecording(String file) throws Exception {
    stopPlaying();
    // Music stops for it, and it can't be had during a call.
    if (!takeFocus(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE, RECORDING_INTERRUPTED)) {
      throw new IllegalStateException("something else has the sound");
    }
    MediaRecorder next = new MediaRecorder(app);
    try {
      next.setAudioSource(MediaRecorder.AudioSource.MIC);
      next.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
      next.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
      next.setAudioChannels(1);
      next.setAudioSamplingRate(SAMPLES);
      next.setAudioEncodingBitRate(BITS);
      next.setOutputFile(file);
      next.prepare();
      next.start();
    } catch (Exception e) {
      next.release();
      dropFocus();
      throw e;
    }
    recorder = next;
    level();
    worker.post(listening);
  }

  // Throws when there's nothing in the file.
  private static void stopRecording() {
    if (recorder == null) throw new IllegalStateException("not recording");
    MediaRecorder last = recorder;
    recorder = null;
    worker.removeCallbacks(listening);
    try {
      last.stop();
    } finally {
      last.release();
      dropFocus();
    }
  }

  private static final Runnable listening =
      new Runnable() {
        @Override
        public void run() {
          if (recorder == null) return;
          try {
            heard(recorder.getMaxAmplitude());
          } catch (RuntimeException e) {
            // It says so once it's stopped.
          }
          worker.postDelayed(this, EVERY);
        }
      };

  private static synchronized void heard(int loud) {
    loudest = Math.max(loudest, loud);
  }

  private static void startPlaying(String file, int from) throws Exception {
    // What says a call came is the recording's while there's one.
    if (recorder != null) throw new IllegalStateException("recording");
    stopPlaying();
    if (!takeFocus(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT, PLAYING_INTERRUPTED)) {
      throw new IllegalStateException("something else has the sound");
    }
    MediaPlayer next = new MediaPlayer();
    try {
      next.setAudioAttributes(SPEECH);
      next.setDataSource(file);
      next.prepare();
      if (from > 0) next.seekTo(from, MediaPlayer.SEEK_CLOSEST);
      next.setOnCompletionListener((which) -> over(which, ENDED));
      // Broken halfway: as good as over.
      next.setOnErrorListener(
          (which, what, extra) -> {
            over(which, ENDED);
            return true;
          });
      next.start();
      app.registerReceiver(
          unplugged,
          new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
          null,
          worker,
          NOT_EXPORTED);
    } catch (Exception e) {
      next.release();
      dropFocus();
      throw e;
    }
    player = next;
    applySpeed();
  }

  private static void over(MediaPlayer which, int event) {
    if (which != player) return;
    safely(VoiceBridge::stopPlaying);
    nativeOnEvent(event);
  }

  private static void applySpeed() {
    if (player == null) return;
    try {
      player.setPlaybackParams(new PlaybackParams().setSpeed(speed));
    } catch (RuntimeException e) {
      // This phone plays it only as it was said.
    }
  }

  private static void stopPlaying() {
    if (player == null) return;
    at();
    MediaPlayer last = player;
    player = null;
    last.release();
    app.unregisterReceiver(unplugged);
    dropFocus();
  }

  // Headphones pulled out: not on to everyone around.
  private static final BroadcastReceiver unplugged =
      new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
          if (player != null) over(player, PLAYING_INTERRUPTED);
        }
      };

  // `interrupted` is told if another app, as a call, takes it.
  private static boolean takeFocus(int kind, int interrupted) {
    dropFocus();
    AudioFocusRequest next =
        new AudioFocusRequest.Builder(kind)
            .setAudioAttributes(SPEECH)
            .setWillPauseWhenDucked(true)
            .setOnAudioFocusChangeListener(
                (change) -> {
                  if (change >= 0 || focus == null) return;
                  if (interrupted == RECORDING_INTERRUPTED) nativeOnEvent(interrupted);
                  else if (player != null) over(player, interrupted);
                },
                worker)
            .build();
    if (audio.requestAudioFocus(next) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) return false;
    focus = next;
    return true;
  }

  private static void dropFocus() {
    if (focus == null) return;
    AudioFocusRequest last = focus;
    focus = null;
    audio.abandonAudioFocusRequest(last);
  }
}
