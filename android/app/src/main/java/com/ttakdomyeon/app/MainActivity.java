package com.ttakdomyeon.app;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final int NAVY = Color.parseColor("#0B1220");

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // v1.0.0: 로컬 플러그인(파일 열기·도면 폴더·원본 삭제) — 반드시 super.onCreate 이전에 등록
        registerPlugin(TtakFileBridgePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        // v1.0.1: Android 15+ Edge-to-Edge 에서 시스템 내비게이션 바(3버튼/제스처)가 하단 UI(딱공수 배너·툴바)를
        //   가려 터치가 먹통이 되던 문제 — 시스템 바·컷아웃 높이만큼 네이티브 padding 으로 피하고,
        //   WebView 에는 inset 0 을 넘겨 CSS env(safe-area-inset-*) 와 이중 여백이 생기지 않게 한다.
        applyEdgeToEdgeInsets();
        setupBackNavigation();
    }

    @SuppressWarnings("deprecation")
    private void applyEdgeToEdgeInsets() {
        Window window = getWindow();
        window.setStatusBarColor(NAVY);
        window.setNavigationBarColor(NAVY);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setNavigationBarContrastEnforced(false);
        }

        // 다크 UI — 상태바·내비게이션 아이콘을 밝게
        WindowInsetsControllerCompat controller = new WindowInsetsControllerCompat(window, window.getDecorView());
        controller.setAppearanceLightStatusBars(false);
        controller.setAppearanceLightNavigationBars(false);

        View decor = window.getDecorView();
        decor.setBackgroundColor(NAVY);
        ViewCompat.setOnApplyWindowInsetsListener(decor, (v, windowInsets) -> {
            Insets bars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            boolean imeVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime());
            int bottom = Math.max(bars.bottom, imeVisible ? ime.bottom : 0);
            v.setPadding(bars.left, bars.top, bars.right, bottom);

            // WebView 에는 inset 을 0 으로 넘긴다 — env(safe-area-inset-*) 이중 적용 방지
            WindowInsetsCompat zeroed = new WindowInsetsCompat.Builder(windowInsets)
                .setInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout(),
                    Insets.of(0, 0, 0, 0)
                )
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                .setVisible(WindowInsetsCompat.Type.ime(), false)
                .build();
            return zeroed;
        });
        ViewCompat.requestApplyInsets(decor);
    }

    // v1.0.1: Android 하드웨어/제스처 뒤로 가기 — 기본(앱 바로 종료) 대신 JS 에 먼저 물어본다.
    //   JS(window.__ttakHandleBack)는 열린 모달/시트 닫기 → 측정·분할 해제 → 도면 닫기 확인 팝업
    //   → 홈에서는 종료 확인 팝업 순으로 처리하고, 항상 true 를 돌려준다.
    //   (JS 가 없거나 응답이 없을 때만 기본 종료 동작으로 떨어진다.)
    private void setupBackNavigation() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                handleTtakBack();
            }
        });
    }

    private void handleTtakBack() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) {
            finish();
            return;
        }
        webView.evaluateJavascript(
            "(function(){try{if(typeof window.__ttakHandleBack==='function'){return window.__ttakHandleBack()?'1':'0';}}catch(e){}return '0';})()",
            value -> {
                boolean handled = value != null && value.contains("1");
                if (!handled) {
                    finish();
                }
            }
        );
    }
}
