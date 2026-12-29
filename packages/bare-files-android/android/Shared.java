package bare.files.android;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ProviderInfo;
import android.net.Uri;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

// What another app shared: words, files, or both. Anyone can send one, with
// anything in it, so nothing here is trusted: words are cut to a length, only
// so many files are opened, and never one of ekho's own.
class Shared {
  // Far longer than any message, and the most files at once.
  private static final int LONGEST = 20000;
  static final int MOST = 20;

  // The longest id taken of a chat picked in the share menu.
  private static final int ID = 1000;

  String text = "";
  // The chat picked in the share menu itself (Offered), or null. Any app can
  // say one, so it only picks where this waits.
  String to = null;
  final List<FilesBridge.Opened> files = new ArrayList<>();
  // Files that couldn't be opened, or were too many.
  int left = 0;

  static Shared from(Context context, Intent intent) {
    Shared shared = new Shared();
    try {
      String to = intent.getStringExtra(Intent.EXTRA_SHORTCUT_ID);
      if (to != null && to.length() <= ID) shared.to = to;
      CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
      if (text != null) {
        shared.text = text.subSequence(0, Math.min(text.length(), LONGEST)).toString();
      }
      for (Object file : filesOf(intent)) shared.add(context, file);
    } catch (RuntimeException e) {
      // Extras that can't be read: whatever was before them.
      shared.left++;
    }
    return shared;
  }

  // One file ekho has open already, null when it couldn't be opened.
  static Shared of(FilesBridge.Opened file) {
    Shared shared = new Shared();
    if (file == null) shared.left++;
    else shared.files.add(file);
    return shared;
  }

  // Ones picked for ekho, each opened here.
  static Shared of(Context context, List<Uri> uris) {
    Shared shared = new Shared();
    for (Uri uri : uris) shared.add(context, uri);
    return shared;
  }

  @SuppressWarnings("deprecation")
  private static List<?> filesOf(Intent intent) {
    if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
      List<?> all = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
      return all == null ? List.of() : all;
    }
    Object one = intent.getParcelableExtra(Intent.EXTRA_STREAM);
    return one == null ? List.of() : List.of(one);
  }

  private void add(Context context, Object file) {
    boolean fits = files.size() < MOST && file instanceof Uri && foreign(context, (Uri) file);
    FilesBridge.Opened opened = fits ? FilesBridge.open(context, (Uri) file) : null;
    if (opened == null) left++;
    else files.add(opened);
  }

  // Another app's, through its provider. A path (`file:`) is opened as ekho,
  // so it could name ekho's own files, keys and all.
  private static boolean foreign(Context context, Uri uri) {
    if (!"content".equals(uri.getScheme()) || uri.getAuthority() == null) return false;
    String authority = uri.getAuthority();
    // `10@media`: another user's on this phone.
    authority = authority.substring(authority.lastIndexOf('@') + 1);
    ProviderInfo owner = context.getPackageManager().resolveContentProvider(authority, 0);
    return owner == null || !context.getPackageName().equals(owner.packageName);
  }

  void close() {
    for (FilesBridge.Opened file : files) file.close();
    files.clear();
  }

  String toJson() throws JSONException {
    JSONArray all = new JSONArray();
    for (FilesBridge.Opened file : files) {
      JSONObject one = new JSONObject();
      one.put("fd", file.fd);
      one.put("name", file.name);
      one.put("size", file.size < 0 ? JSONObject.NULL : file.size);
      all.put(one);
    }
    JSONObject json = new JSONObject();
    json.put("text", text);
    json.put("to", to == null ? JSONObject.NULL : to);
    json.put("files", all);
    json.put("left", left);
    return json.toString();
  }
}
