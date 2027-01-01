package com.ttakdomyeon.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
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
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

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
 *
 * v1.0.4 — 카톡·외부 앱에서 도면 열기 수리:
 *  - ACTION_VIEW(content://·file://) 와 ACTION_SEND(EXTRA_STREAM · ClipData) 를 모두 받는다.
 *  - 콜드 스타트(load() 의 getActivity().getIntent()) 진입 인텐트를 처리하고, 같은 인텐트의 중복 전달을 막는다.
 *  - OpenableColumns.DISPLAY_NAME 의 실제 확장자(.dwg/.dxf · 대소문자 무시)로 검증하고, 확장자가 없는
 *    octet-stream URI 는 첫 바이트(DWG "AC10" · DXF "0/SECTION")로 형식을 확인한다. 지원 외 파일은
 *    크래시 없이 fileOpenRejected 이벤트로 안내 문구만 보낸다.
 *  - content:// 임시 URI 는 앱 내부 캐시(opened/)로 복사해 최근 도면에서 다시 열 수 있게 한다.
 *    135MB 같은 대용량은 128KB 버퍼 스트리밍 복사(작업 스레드 · 진행률 fileOpenProgress · 전체 byte[] 적재 없음)로 처리하고,
 *    캐시는 용량 상한(450MB)·건수 상한(12개) LRU 로 정리한다.
 */
@CapacitorPlugin(name = "TtakFileBridge")
public class TtakFileBridgePlugin extends Plugin {

    private static final String PREFS = "ttak_file_bridge";
    private static final String KEY_FOLDER_URI = "folder_uri";
    private static final String KEY_FOLDER_NAME = "folder_name";
    private static final int MAX_FILES = 500;
    private static final int MAX_DEPTH = 6;

    /** v1.0.4: 외부에서 연 도면 내부 캐시(opened/) 상한 — 135MB 도면 3개 이상을 담을 수 있는 크기 */
    private static final long MAX_CACHE_BYTES = 450L * 1024L * 1024L;
    private static final int MAX_CACHE_FILES = 12;
    /** v1.0.4: 스트리밍 복사 버퍼 — 파일 전체를 byte[] 로 올리지 않는다 */
    private static final int COPY_BUFFER_BYTES = 128 * 1024;
    /** v1.0.4: 같은 인텐트가 짧은 시간 안에 두 번 전달(콜드 스타트 + onNewIntent)될 때 중복 열기를 막는 창 */
    private static final long DUP_WINDOW_MS = 1500L;

    private static final String EVENT_FILE_OPENED = "fileOpened";
    private static final String EVENT_FILE_REJECTED = "fileOpenRejected";
    private static final String EVENT_FILE_PROGRESS = "fileOpenProgress";

    private final Object dedupeLock = new Object();
    private Intent lastIntentRef = null;
    private String lastIntentKey = null;
    private long lastIntentAt = 0L;
    private ExecutorService incomingExecutor = null;

    private static boolean isDrawingName(String name) {
        if (name == null) return false;
        String lower = name.toLowerCase(Locale.ROOT);
        return lower.endsWith(".dwg") || lower.endsWith(".dxf");
    }

    /** .dwg → "dwg" · .dxf → "dxf" (대소문자 무시), 그 외 null */
    private static String kindFromName(String name) {
        if (name == null) return null;
        String lower = name.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".dwg")) return "dwg";
        if (lower.endsWith(".dxf")) return "dxf";
        return null;
    }

    /** 이름 끝에 확장자처럼 보이는 점+영숫자(1~8자)가 있는지 — "plan.pdf" true · "plan" false */
    private static boolean hasExtension(String name) {
        if (name == null) return false;
        int dot = name.lastIndexOf('.');
        if (dot <= 0 || dot >= name.length() - 1) return false;
        String ext = name.substring(dot + 1);
        if (ext.length() > 8) return false;
        for (int i = 0; i < ext.length(); i++) {
            char ch = ext.charAt(i);
            boolean ok = (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9');
            if (!ok) return false;
        }
        return true;
    }

    /** 도면 전용 MIME → "dwg" / "dxf" (octet-stream 처럼 형식을 모르는 MIME 은 null) */
    private static String kindFromMime(String mime) {
        if (mime == null) return null;
        String m = mime.toLowerCase(Locale.ROOT).trim();
        if (
            m.equals("application/acad") ||
            m.equals("application/x-acad") ||
            m.equals("application/dwg") ||
            m.equals("application/x-dwg") ||
            m.equals("image/vnd.dwg") ||
            m.equals("image/x-dwg")
        ) return "dwg";
        if (
            m.equals("application/dxf") ||
            m.equals("application/x-dxf") ||
            m.equals("image/vnd.dxf") ||
            m.equals("image/x-dxf")
        ) return "dxf";
        return null;
    }

    /** v1.0.4: 확장자·MIME 이 모두 모를 때 첫 64바이트로 DWG/DXF 를 판별한다 */
    private static String sniffKind(byte[] head, int len) {
        if (head == null || len <= 0) return null;
        // DWG 헤더: "AC10xx" (예: AC1027)
        if (len >= 4 && head[0] == 'A' && head[1] == 'C' && head[2] == '1' && head[3] >= '0' && head[3] <= '9') return "dwg";
        int start = 0;
        // UTF-8 BOM 건너뛰기
        if (len >= 3 && (head[0] & 0xFF) == 0xEF && (head[1] & 0xFF) == 0xBB && (head[2] & 0xFF) == 0xBF) start = 3;
        int end = len;
        while (start < end && (head[start] == ' ' || head[start] == '\t' || head[start] == '\r' || head[start] == '\n')) start++;
        if (start >= end) return null;
        String s = new String(head, start, Math.min(end - start, 64), StandardCharsets.ISO_8859_1);
        if (s.startsWith("AutoCAD Binary DXF")) return "dxf";
        if (s.startsWith("0\nSECTION") || s.startsWith("0\r\nSECTION")) return "dxf";
        return null;
    }

    private static void closeQuietly(InputStream in) {
        try {
            if (in != null) in.close();
        } catch (Exception ignored) {}
    }

    private static void deleteQuietly(File f) {
        try {
            if (f != null && f.exists()) f.delete();
        } catch (Exception ignored) {}
    }

    private static String safeFileName(String name) {
        if (name == null || name.trim().isEmpty()) return "drawing";
        String s = name.trim();
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length() && sb.length() < 80; i++) {
            char ch = s.charAt(i);
            boolean bad =
                ch == '/' || ch == '\\' || ch == ':' || ch == '*' || ch == '?' || ch == '"' ||
                ch == '<' || ch == '>' || ch == '|' || ch == '\n' || ch == '\r' || ch == '\t';
            sb.append(bad ? '_' : ch);
        }
        String out = sb.toString();
        return out.isEmpty() ? "drawing" : out;
    }

    // ---------------------------------------------------------------------
    // v1.0.4: 외부 인텐트 수신 — 콜드 스타트(load) · onNewIntent 공통 창구
    // ---------------------------------------------------------------------
    @Override
    public void load() {
        super.load();
        try {
            Activity activity = getActivity();
            if (activity == null) return;
            // 콜드 스타트: 앱을 열게 만든 인텐트(getIntent)는 onNewIntent 로 오지 않으므로 여기서 꺼낸다.
            Intent intent = activity.getIntent();
            if (intent != null) enqueueIncoming(intent, true);
        } catch (Exception ignored) {}
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        enqueueIncoming(intent, false);
    }

    private synchronized ExecutorService ensureExecutor() {
        if (incomingExecutor == null) {
            incomingExecutor = Executors.newSingleThreadExecutor(r -> {
                Thread t = new Thread(r, "ttak-file-open");
                t.setDaemon(true);
                return t;
            });
        }
        return incomingExecutor;
    }

    /** ACTION_VIEW(data) · ACTION_SEND(EXTRA_STREAM · ClipData) 에서 도면 URI 를 꺼내 작업 스레드에서 연다 */
    private void enqueueIncoming(Intent intent, boolean coldStart) {
        if (intent == null) return;
        final String action = intent.getAction();
        final List<Uri> candidates = new ArrayList<>();
        final String via;
        if (Intent.ACTION_VIEW.equals(action)) {
            Uri data = intent.getData();
            if (data != null) candidates.add(data);
            via = "view";
        } else if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            collectSendUris(intent, candidates);
            via = "send";
        } else {
            return;
        }
        if (candidates.isEmpty()) return;
        final Uri uri = candidates.get(0);
        final String key = via + "|" + action + "|" + uri;
        final long now = System.currentTimeMillis();
        synchronized (dedupeLock) {
            // 같은 Intent 인스턴스가 다시 오면(콜드 스타트 후 재전달) 시간과 무관하게 무시한다.
            if (intent == lastIntentRef && key.equals(lastIntentKey)) return;
            // 서로 다른 인스턴스라도 같은 URI 가 짧은 시간 안에 두 번 오면 중복 열기로 본다.
            if (key.equals(lastIntentKey) && now - lastIntentAt < DUP_WINDOW_MS) return;
            lastIntentRef = intent;
            lastIntentKey = key;
            lastIntentAt = now;
        }
        final String intentMime = intent.getType();
        try {
            ensureExecutor().execute(() -> {
                try {
                    openIncoming(uri, via, intentMime);
                } catch (Throwable t) {
                    notifyRejected(null, "도면을 불러오지 못했어요. 파일을 다시 열어 보세요.");
                }
            });
        } catch (Exception ignored) {}
    }

    @SuppressWarnings("deprecation")
    private void collectSendUris(Intent intent, List<Uri> out) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                Uri single = intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
                if (single != null) out.add(single);
            } else {
                Object raw = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (raw instanceof Uri) out.add((Uri) raw);
            }
        } catch (Exception ignored) {}
        try {
            ClipData clip = intent.getClipData();
            if (clip != null) {
                for (int i = 0; i < clip.getItemCount(); i++) {
                    Uri u = clip.getItemAt(i).getUri();
                    if (u != null && !out.contains(u)) out.add(u);
                }
            }
        } catch (Exception ignored) {}
    }

    /** URI 메타 — OpenableColumns.DISPLAY_NAME / SIZE / COLUMN_LAST_MODIFIED */
    private DocMeta queryMeta(Uri uri, String fallbackMime) {
        DocMeta m = new DocMeta();
        m.mime = fallbackMime;
        String scheme = uri.getScheme();
        if ("content".equals(scheme)) {
            ContentResolver resolver = getContext().getContentResolver();
            try {
                String t = resolver.getType(uri);
                if (t != null && !t.isEmpty()) m.mime = t;
            } catch (Exception ignored) {}
            try (Cursor c = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    int si = c.getColumnIndex(OpenableColumns.SIZE);
                    if (ni >= 0 && !c.isNull(ni)) m.name = c.getString(ni);
                    if (si >= 0 && !c.isNull(si)) m.size = c.getLong(si);
                }
            } catch (Exception ignored) {}
            try (Cursor c = resolver.query(uri, new String[] { DocumentsContract.Document.COLUMN_LAST_MODIFIED }, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int li = c.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED);
                    if (li >= 0 && !c.isNull(li)) m.lastModified = c.getLong(li);
                }
            } catch (Exception ignored) {}
        } else if ("file".equals(scheme)) {
            String path = uri.getPath();
            if (path != null) {
                File f = new File(path);
                m.name = f.getName();
                m.size = f.length();
                m.lastModified = f.lastModified();
            }
        }
        if (m.name == null || m.name.trim().isEmpty()) {
            String seg = uri.getLastPathSegment();
            if (seg != null) {
                String decoded = Uri.decode(seg);
                int slash = decoded.lastIndexOf('/');
                if (slash >= 0 && slash + 1 < decoded.length()) decoded = decoded.substring(slash + 1);
                int colon = decoded.lastIndexOf(':');
                if (colon >= 0 && colon + 1 < decoded.length()) decoded = decoded.substring(colon + 1);
                if (!decoded.isEmpty()) m.name = decoded;
            }
        }
        return m;
    }

    private static final class DocMeta {
        String name;
        long size;
        long lastModified;
        String mime;
    }

    private File openedCacheDir() {
        File dir = new File(getContext().getCacheDir(), "opened");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    /**
     * v1.0.4: 도면 하나를 검증 → 내부 캐시로 스트리밍 복사 → fileOpened 이벤트.
     * 작업 스레드에서 실행되며 파일 전체를 메모리에 올리지 않는다(128KB 버퍼).
     */
    private void openIncoming(Uri uri, String via, String intentMime) {
        Context ctx = getContext();
        if (ctx == null) return;
        DocMeta meta = queryMeta(uri, intentMime);
        String kind = kindFromName(meta.name);
        String mimeKind = kindFromMime(meta.mime);
        boolean extless = !hasExtension(meta.name);
        boolean unknownMime =
            meta.mime == null || meta.mime.isEmpty() || "*/*".equals(meta.mime) || "application/octet-stream".equalsIgnoreCase(meta.mime);

        boolean needsSniff = false;
        if (kind == null) {
            if (mimeKind != null && extless) {
                // 확장자가 없거나 이름만 있고 MIME 이 도면 전용이면 MIME 을 믿는다.
                kind = mimeKind;
                if (meta.name == null || meta.name.trim().isEmpty()) meta.name = "drawing." + kind;
                else meta.name = meta.name + "." + kind;
            } else if (extless && (unknownMime || mimeKind != null)) {
                // 카톡 등이 확장자 없는 octet-stream URI 를 넘긴 경우 — 첫 바이트로 판별한다.
                needsSniff = true;
            }
        }
        if (kind == null && !needsSniff) {
            notifyRejected(meta.name, "DWG 또는 DXF 파일만 열 수 있어요.");
            return;
        }

        InputStream in = null;
        File outFile = null;
        try {
            if ("content".equals(uri.getScheme())) {
                in = ctx.getContentResolver().openInputStream(uri);
            } else if ("file".equals(uri.getScheme())) {
                String p = uri.getPath();
                if (p != null) in = new FileInputStream(p);
            }
            if (in == null) {
                notifyRejected(meta.name, "도면을 불러오지 못했어요. 파일을 다시 열어 보세요.");
                return;
            }
            final InputStream srcStream = in;
            byte[] head = new byte[64];
            int headLen = 0;
            if (needsSniff) {
                headLen = readHead(srcStream, head);
                String sniffed = sniffKind(head, headLen);
                if (sniffed == null) {
                    closeQuietly(srcStream);
                    notifyRejected(meta.name, "DWG 또는 DXF 파일만 열 수 있어요.");
                    return;
                }
                kind = sniffed;
                String base = (meta.name == null || meta.name.trim().isEmpty()) ? "drawing" : meta.name.trim();
                meta.name = base + "." + kind;
            }

            // 캐시 정리(자리 만들기) → 새 파일 스트리밍 복사 → 다시 상한 유지(LRU)
            pruneOpenedCache(null, 0L);
            File dir = openedCacheDir();
            outFile = new File(dir, "opened-" + System.currentTimeMillis() + "-" + safeFileName(meta.name));
            final long total = meta.size > 0 ? meta.size : -1L;
            long written = 0;
            int lastPct = -1;
            long lastReportAt = 0L;
            notifyProgress(meta.name, total > 0 ? 0 : -1, 0);
            try (
                InputStream src = srcStream;
                OutputStream os = new BufferedOutputStream(new FileOutputStream(outFile), COPY_BUFFER_BYTES)
            ) {
                if (headLen > 0) {
                    os.write(head, 0, headLen);
                    written += headLen;
                }
                byte[] buf = new byte[COPY_BUFFER_BYTES];
                int n;
                while ((n = src.read(buf)) > 0) {
                    os.write(buf, 0, n);
                    written += n;
                    if (total > 0) {
                        int pct = (int) Math.min(100L, (written * 100L) / total);
                        if (pct >= lastPct + 2 || (pct == 100 && lastPct != 100)) {
                            lastPct = pct;
                            notifyProgress(meta.name, pct, written);
                        }
                    } else {
                        long now = System.currentTimeMillis();
                        if (now - lastReportAt >= 150L) {
                            lastReportAt = now;
                            notifyProgress(meta.name, -1, written);
                        }
                    }
                }
                os.flush();
            }
            outFile.setLastModified(System.currentTimeMillis());
            pruneOpenedCache(outFile, 0L);

            JSObject o = new JSObject();
            o.put("uri", uri.toString());
            o.put("path", outFile.getAbsolutePath());
            o.put("name", meta.name);
            o.put("size", outFile.length());
            o.put("lastModified", meta.lastModified > 0 ? meta.lastModified : System.currentTimeMillis());
            o.put("mime", meta.mime != null ? meta.mime : "");
            o.put("via", via);
            o.put("kind", kind);
            o.put("cached", true);
            notifyListeners(EVENT_FILE_OPENED, o, true);
        } catch (SecurityException se) {
            deleteQuietly(outFile);
            notifyRejected(meta.name, "파일에 접근할 수 없어요. 카톡 등에서 다시 열어 주세요.");
        } catch (Throwable t) {
            deleteQuietly(outFile);
            String msg = (t instanceof OutOfMemoryError) ? "도면이 너무 커서 열 수 없어요." : "도면을 불러오지 못했어요. 파일을 다시 열어 보세요.";
            notifyRejected(meta.name, msg);
        } finally {
            closeQuietly(in);
        }
    }

    private static int readHead(InputStream in, byte[] head) throws Exception {
        int total = 0;
        while (total < head.length) {
            int n = in.read(head, total, head.length - total);
            if (n < 0) break;
            total += n;
        }
        return total;
    }

    /** v1.0.4: opened/ 캐시 LRU 정리 — 용량 450MB · 12개 상한. keep(방금 복사한 파일)는 절대 지우지 않는다. */
    private void pruneOpenedCache(File keep, long reserveBytes) {
        try {
            File dir = openedCacheDir();
            File[] files = dir.listFiles();
            if (files == null) return;
            List<File> all = new ArrayList<>();
            long total = reserveBytes;
            int count = reserveBytes > 0 ? 1 : 0;
            for (File f : files) {
                if (f.isFile()) {
                    all.add(f);
                    total += f.length();
                    count++;
                }
            }
            Collections.sort(all, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
            String keepPath = keep != null ? keep.getAbsolutePath() : null;
            for (File f : all) {
                if (total <= MAX_CACHE_BYTES && count <= MAX_CACHE_FILES) break;
                if (keepPath != null && keepPath.equals(f.getAbsolutePath())) continue;
                long len = f.length();
                if (f.delete()) {
                    total -= len;
                    count--;
                }
            }
        } catch (Exception ignored) {}
    }

    private void notifyRejected(String name, String message) {
        try {
            JSObject o = new JSObject();
            o.put("name", name != null ? name : "");
            o.put("message", message);
            notifyListeners(EVENT_FILE_REJECTED, o, true);
        } catch (Exception ignored) {}
    }

    private void notifyProgress(String name, int percent, long bytes) {
        try {
            JSObject o = new JSObject();
            o.put("name", name != null ? name : "");
            o.put("percent", percent);
            o.put("bytes", bytes);
            notifyListeners(EVENT_FILE_PROGRESS, o, false);
        } catch (Exception ignored) {}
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
