package com.ttakdomyeon.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 딱도면 v1.0.1 — 로컬 Capacitor 플러그인 (JS 이름: TtakFileBridge)
 *
 * Google Play 심사 안전형 파일 관리:
 *  - 전체 저장소 권한(MANAGE_EXTERNAL_STORAGE) 없음. SAF 로 사용자가 고른 폴더·파일에만 접근한다.
 *  - .dwg/.dxf 를 탭하면 ACTION_VIEW(content://) 로 앱이 열리고, 이 플러그인이 fileOpened 이벤트로 JS 에 넘긴다.
 *  - 도면 폴더 1회 허용: ACTION_OPEN_DOCUMENT_TREE(Download 힌트) + takePersistableUriPermission → 폴더 안 .dwg/.dxf 목록.
 *  - 단일 파일 열기: ACTION_OPEN_DOCUMENT + takePersistableUriPermission → 복사 없이 URI 링크만 [최근 연 파일]에 기록.
 *  - 허용한 폴더/파일 안 원본 삭제: DocumentsContract.deleteDocument (확인 팝업은 JS UI 에서 먼저 거친다).
 *  - 파일 바이트는 JS 가 Capacitor.convertFileSrc(uri) 로 로컬 서버를 통해 읽는다(외부 전송 0).
 */
@CapacitorPlugin(name = "TtakFileBridge")
public class TtakFileBridgePlugin extends Plugin {

    private static final String PREFS = "ttak_file_bridge";
    private static final String KEY_FOLDER_URI = "folder_uri";
    private static final String KEY_FOLDER_NAME = "folder_name";
    private static final int MAX_FILES = 500;
    private static final int MAX_DEPTH = 6;

    private static boolean isDrawingName(String name) {
        if (name == null) return false;
        String lower = name.toLowerCase(Locale.ROOT);
        return lower.endsWith(".dwg") || lower.endsWith(".dxf");
    }

    private static void copy(InputStream in, OutputStream out) throws Exception {
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = in.read(buf)) > 0) {
            out.write(buf, 0, n);
        }
        out.flush();
    }

    // ---------------------------------------------------------------------
    // .dwg/.dxf 탭(ACTION_VIEW) 수신 — 콜드 스타트분은 보관했다가 리스너 등록 시 전달된다
    // ---------------------------------------------------------------------
    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (intent == null) return;
        if (!Intent.ACTION_VIEW.equals(intent.getAction())) return;
        Uri data = intent.getData();
        if (data == null) return;
        JSObject file = describeUri(data);
        if (file != null) {
            notifyListeners("fileOpened", file, true);
        }
    }

    /** ACTION_VIEW 로 들어온 content://(또는 file://) 도면 설명 — 도면이 아니면 null */
    private JSObject describeUri(Uri uri) {
        String scheme = uri.getScheme();
        if ("content".equals(scheme)) {
            String name = null;
            long size = 0;
            long lastModified = 0;
            ContentResolver resolver = getContext().getContentResolver();
            try (Cursor c = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    int si = c.getColumnIndex(OpenableColumns.SIZE);
                    if (ni >= 0 && !c.isNull(ni)) name = c.getString(ni);
                    if (si >= 0 && !c.isNull(si)) size = c.getLong(si);
                }
            } catch (Exception ignored) {}
            try (Cursor c = resolver.query(uri, new String[] { DocumentsContract.Document.COLUMN_LAST_MODIFIED }, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int li = c.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED);
                    if (li >= 0 && !c.isNull(li)) lastModified = c.getLong(li);
                }
            } catch (Exception ignored) {}
            if (name == null) {
                String seg = uri.getLastPathSegment();
                if (seg != null) name = Uri.decode(seg);
            }
            if (name == null || !isDrawingName(name)) return null;
            JSObject o = new JSObject();
            o.put("uri", uri.toString());
            o.put("path", "");
            o.put("name", name);
            o.put("size", size);
            o.put("lastModified", lastModified);
            return o;
        }
        if ("file".equals(scheme)) {
            String path = uri.getPath();
            if (path == null) return null;
            File src = new File(path);
            String name = src.getName();
            if (!isDrawingName(name)) return null;
            try {
                File dir = new File(getContext().getCacheDir(), "opened");
                if (!dir.exists()) dir.mkdirs();
                File out = new File(dir, "opened-" + System.currentTimeMillis() + "-" + name);
                try (InputStream in = new FileInputStream(src); OutputStream os = new FileOutputStream(out)) {
                    copy(in, os);
                }
                JSObject o = new JSObject();
                o.put("uri", uri.toString());
                o.put("path", out.getAbsolutePath());
                o.put("name", name);
                o.put("size", out.length());
                o.put("lastModified", out.lastModified());
                return o;
            } catch (Exception e) {
                return null;
            }
        }
        return null;
    }

    // ---------------------------------------------------------------------
    // 도면 폴더 (SAF ACTION_OPEN_DOCUMENT_TREE)
    // ---------------------------------------------------------------------
    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION |
            Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        );
        // v1.0.1: Download 폴더를 기본 위치 힌트로 지정 (Android 8.0+). Download 루트 자체가 막히면 하위 폴더를 고르도록 JS 안내에서 안내한다.
        try {
            Uri initial = Uri.parse("content://com.android.externalstorage.documents/document/primary%3ADownload");
            intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, initial);
        } catch (Exception ignored) {}
        startActivityForResult(call, intent, "folderPicked");
    }

    // ---------------------------------------------------------------------
    // v1.0.1: 단일 파일 선택 (ACTION_OPEN_DOCUMENT) — 파일 복사 없이 URI 링크만 기록
    // ---------------------------------------------------------------------
    @PluginMethod
    public void pickFile(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION |
            Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        );
        startActivityForResult(call, intent, "filePicked");
    }

    @ActivityCallback
    private void filePicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject res = new JSObject();
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            res.put("picked", false);
            call.resolve(res);
            return;
        }
        Uri uri = result.getData().getData();
        if (uri == null) {
            res.put("picked", false);
            call.resolve(res);
            return;
        }
        ContentResolver resolver = getContext().getContentResolver();
        boolean canWrite = false;
        try {
            resolver.takePersistableUriPermission(
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            );
            canWrite = true;
        } catch (Exception e) {
            try {
                resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception ignored) {}
        }
        if (!canWrite) {
            try {
                for (android.content.UriPermission p : resolver.getPersistedUriPermissions()) {
                    if (p.getUri().equals(uri) && p.isWritePermission()) {
                        canWrite = true;
                        break;
                    }
                }
            } catch (Exception ignored) {}
        }
        JSObject file = describeDocumentUri(uri);
        res.put("picked", true);
        res.put("uri", file.optString("uri", uri.toString()));
        res.put("path", "");
        res.put("name", file.optString("name", "drawing"));
        res.put("size", file.optLong("size", 0));
        res.put("lastModified", file.optLong("lastModified", 0));
        res.put("canWrite", canWrite);
        call.resolve(res);
    }

    /** content:// 문서의 이름·크기·수정시각 (확장자 검증은 JS 에서) */
    private JSObject describeDocumentUri(Uri uri) {
        String name = null;
        long size = 0;
        long lastModified = 0;
        ContentResolver resolver = getContext().getContentResolver();
        try (Cursor c = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                int si = c.getColumnIndex(OpenableColumns.SIZE);
                if (ni >= 0 && !c.isNull(ni)) name = c.getString(ni);
                if (si >= 0 && !c.isNull(si)) size = c.getLong(si);
            }
        } catch (Exception ignored) {}
        try (Cursor c = resolver.query(uri, new String[] { DocumentsContract.Document.COLUMN_LAST_MODIFIED }, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int li = c.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED);
                if (li >= 0 && !c.isNull(li)) lastModified = c.getLong(li);
            }
        } catch (Exception ignored) {}
        if (name == null) {
            String seg = uri.getLastPathSegment();
            if (seg != null) {
                String decoded = Uri.decode(seg);
                int slash = decoded.lastIndexOf('/');
                if (slash >= 0 && slash + 1 < decoded.length()) decoded = decoded.substring(slash + 1);
                int colon = decoded.lastIndexOf(':');
                if (colon >= 0 && colon + 1 < decoded.length()) decoded = decoded.substring(colon + 1);
                name = decoded;
            }
        }
        JSObject o = new JSObject();
        o.put("uri", uri.toString());
        o.put("path", "");
        o.put("name", name != null ? name : "drawing");
        o.put("size", size);
        o.put("lastModified", lastModified);
        return o;
    }

    /** v1.0.1: 홈(도면 목록)에서 「종료」 확인 후에만 호출 — 앱 종료 */
    @PluginMethod
    public void exitApp(PluginCall call) {
        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(activity::finish);
        }
    }

    @ActivityCallback
    private void folderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject res = new JSObject();
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            res.put("connected", false);
            call.resolve(res);
            return;
        }
        Uri treeUri = result.getData().getData();
        if (treeUri == null) {
            res.put("connected", false);
            call.resolve(res);
            return;
        }
        ContentResolver resolver = getContext().getContentResolver();
        try {
            resolver.takePersistableUriPermission(
                treeUri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            );
        } catch (Exception e) {
            try {
                resolver.takePersistableUriPermission(treeUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception ignored) {}
        }
        String name = queryTreeName(treeUri);
        getContext()
            .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_FOLDER_URI, treeUri.toString())
            .putString(KEY_FOLDER_NAME, name)
            .apply();
        res.put("connected", true);
        res.put("uri", treeUri.toString());
        res.put("name", name);
        call.resolve(res);
    }

    @PluginMethod
    public void getFolder(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String uriStr = prefs.getString(KEY_FOLDER_URI, null);
        JSObject res = new JSObject();
        if (uriStr == null) {
            res.put("connected", false);
            call.resolve(res);
            return;
        }
        res.put("connected", true);
        res.put("uri", uriStr);
        res.put("name", prefs.getString(KEY_FOLDER_NAME, "도면 폴더"));
        call.resolve(res);
    }

    @PluginMethod
    public void listFolder(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String uriStr = prefs.getString(KEY_FOLDER_URI, null);
        JSObject res = new JSObject();
        JSArray arr = new JSArray();
        if (uriStr == null) {
            res.put("connected", false);
            res.put("items", arr);
            call.resolve(res);
            return;
        }
        String name = prefs.getString(KEY_FOLDER_NAME, "도면 폴더");
        Uri treeUri = Uri.parse(uriStr);
        List<JSObject> found = new ArrayList<>();
        res.put("connected", true);
        res.put("uri", uriStr);
        res.put("name", name);
        try {
            String rootId = DocumentsContract.getTreeDocumentId(treeUri);
            walkFolder(getContext().getContentResolver(), treeUri, rootId, 0, found);
            for (JSObject o : found) {
                arr.put(o);
            }
            res.put("items", arr);
            res.put("truncated", found.size() >= MAX_FILES);
        } catch (Exception e) {
            res.put("items", arr);
            res.put("truncated", false);
            res.put("error", e.getMessage() != null ? e.getMessage() : "폴더를 읽지 못했어요.");
        }
        call.resolve(res);
    }

    /** 폴더 안 .dwg/.dxf 를 하위 폴더까지 모은다 (최대 500개 · 깊이 6) */
    private void walkFolder(ContentResolver resolver, Uri treeUri, String parentDocId, int depth, List<JSObject> out) {
        if (depth > MAX_DEPTH || out.size() >= MAX_FILES) return;
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        String[] projection = new String[] {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED,
        };
        try (Cursor c = resolver.query(childrenUri, projection, null, null, null)) {
            if (c == null) return;
            while (c.moveToNext() && out.size() < MAX_FILES) {
                String docId = c.getString(0);
                String displayName = c.isNull(1) ? null : c.getString(1);
                String mime = c.isNull(2) ? null : c.getString(2);
                long size = c.isNull(3) ? 0 : c.getLong(3);
                long lastModified = c.isNull(4) ? 0 : c.getLong(4);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    walkFolder(resolver, treeUri, docId, depth + 1, out);
                } else if (isDrawingName(displayName)) {
                    Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
                    JSObject o = new JSObject();
                    o.put("uri", docUri.toString());
                    o.put("path", "");
                    o.put("name", displayName);
                    o.put("size", size);
                    o.put("lastModified", lastModified);
                    out.add(o);
                }
            }
        } catch (Exception ignored) {
            // 권한이 사라진 하위 폴더 등은 건너뛴다
        }
    }

    @PluginMethod
    public void clearFolder(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String uriStr = prefs.getString(KEY_FOLDER_URI, null);
        if (uriStr != null) {
            try {
                getContext()
                    .getContentResolver()
                    .releasePersistableUriPermission(
                        Uri.parse(uriStr),
                        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                    );
            } catch (Exception ignored) {}
        }
        prefs.edit().remove(KEY_FOLDER_URI).remove(KEY_FOLDER_NAME).apply();
        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    /** SAF 허용 폴더 안 원본 파일 삭제 — JS 확인 팝업 뒤에만 호출된다 */
    @PluginMethod
    public void deleteDocument(PluginCall call) {
        String uriStr = call.getString("uri");
        JSObject res = new JSObject();
        if (uriStr == null || uriStr.isEmpty()) {
            res.put("deleted", false);
            res.put("error", "파일 위치가 없어요.");
            call.resolve(res);
            return;
        }
        try {
            boolean ok = DocumentsContract.deleteDocument(getContext().getContentResolver(), Uri.parse(uriStr));
            res.put("deleted", ok);
            if (!ok) res.put("error", "삭제 권한이 없거나 파일을 지울 수 없어요.");
        } catch (Exception e) {
            res.put("deleted", false);
            res.put("error", e.getMessage() != null ? e.getMessage() : "삭제하지 못했어요.");
        }
        call.resolve(res);
    }

    private String queryTreeName(Uri treeUri) {
        try {
            String docId = DocumentsContract.getTreeDocumentId(treeUri);
            Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
            try (Cursor c = getContext().getContentResolver().query(docUri, new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int i = c.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME);
                    if (i >= 0 && !c.isNull(i)) return c.getString(i);
                }
            }
        } catch (Exception ignored) {}
        String seg = treeUri.getLastPathSegment();
        String decoded = seg != null ? Uri.decode(seg) : "";
        int idx = decoded.lastIndexOf('/');
        if (idx >= 0 && idx + 1 < decoded.length()) return decoded.substring(idx + 1);
        return decoded.isEmpty() ? "도면 폴더" : decoded;
    }
}
