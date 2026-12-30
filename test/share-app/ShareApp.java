package casa.cassidy.ekho.testshare;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Parcel;
import android.os.Parcelable;
import java.util.ArrayList;

// Another app sharing into ekho, for scripts/share-android.sh, which says
// what with
//   am start -n .../.ShareApp --es what words|photo|photos|slow|own|huge|odd [--es to <chat>] [--ez menu true]
public class ShareApp extends Activity {
  // A class ekho doesn't have, so reading the extras throws there.
  public static class Odd implements Parcelable {
    public static final Creator<Odd> CREATOR =
        new Creator<>() {
          @Override
          public Odd createFromParcel(Parcel in) {
            return new Odd();
          }

          @Override
          public Odd[] newArray(int size) {
            return new Odd[size];
          }
        };

    @Override
    public int describeContents() {
      return 0;
    }

    @Override
    public void writeToParcel(Parcel out, int flags) {}
  }

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    Intent send = new Intent(Intent.ACTION_SEND).setPackage("casa.cassidy.ekho");
    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    switch (getIntent().getStringExtra("what")) {
      case "words":
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_TEXT, "Trail map\nhttps://example.com/trail");
        break;
      case "photo":
        photo(send, "trip.jpg");
        break;
      case "slow":
        photo(send, "slow.jpg");
        break;
      case "photos":
        ArrayList<Uri> all = new ArrayList<>();
        for (String name : new String[] {"one.jpg", "missing.jpg", "two.jpg"}) all.add(uri(name));
        send.setAction(Intent.ACTION_SEND_MULTIPLE).setType("image/*");
        send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, all);
        ClipData clip = ClipData.newRawUri("", all.get(0));
        for (Uri one : all.subList(1, all.size())) clip.addItem(new ClipData.Item(one));
        send.setClipData(clip);
        break;
      case "own":
        // ekho's own keys, by their path: only ekho could open that.
        android.os.StrictMode.setVmPolicy(new android.os.StrictMode.VmPolicy.Builder().build());
        send.setType("application/json");
        send.putExtra(
            Intent.EXTRA_STREAM, Uri.parse("file:///data/data/casa.cassidy.ekho/files/state.json"));
        break;
      case "huge":
        send.setType("text/plain");
        // About as much as Android passes between apps when one has to start.
        send.putExtra(Intent.EXTRA_TEXT, "huge " + "words ".repeat(15000));
        break;
      case "odd":
        send.setType("text/plain");
        send.putExtra("odd", new Odd());
        send.putExtra(Intent.EXTRA_TEXT, "odd words");
        break;
    }
    // As when a chat ekho offers in the share menu is picked there.
    String to = getIntent().getStringExtra("to");
    if (to != null) send.putExtra(Intent.EXTRA_SHORTCUT_ID, to);
    // Android's own share menu, with every app in it.
    if (getIntent().getBooleanExtra("menu", false)) {
      send = Intent.createChooser(send.setPackage(null), null);
    }
    startActivity(send);
    finish();
  }

  private void photo(Intent send, String name) {
    send.setType("image/jpeg");
    send.putExtra(Intent.EXTRA_STREAM, uri(name));
    send.setClipData(ClipData.newRawUri("", uri(name)));
  }

  private static Uri uri(String name) {
    return Uri.parse("content://casa.cassidy.ekho.testshare/" + name);
  }
}
