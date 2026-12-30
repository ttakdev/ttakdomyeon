package com.ttakdomyeon.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // v1.0.0: 로컬 플러그인(파일 열기·도면 폴더·원본 삭제) — 반드시 super.onCreate 이전에 등록
        registerPlugin(TtakFileBridgePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
