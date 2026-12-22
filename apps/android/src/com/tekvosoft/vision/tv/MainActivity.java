package com.tekvosoft.vision.tv;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Vision TV: o Vision em tela cheia na Android TV, Google TV, Fire TV e TV Box.
 *
 * O app é só a moldura: abre o Vision do servidor, que reconhece o "VisionTV" do
 * user agent e mostra as telas da TV (frontend/src/tv). Por isso ele está sempre
 * na versão mais nova, sem reinstalar. Aqui fica o que a página não alcança: a
 * tecla Voltar e as de mídia, o teclado da TV, a tela acesa durante o vídeo, a
 * tela de "sem internet" e recomeçar sozinho se o navegador interno cair.
 */
public class MainActivity extends Activity {

    private static final String TAG = "VisionTV";
    private static final int FUNDO = 0xFF0B0A12;
    /** Quanto esperar o Vision aparecer antes de dizer que não deu. */
    private static final long LIMITE_ABRIR = 30_000;
    private static final long TENTAR_DE_NOVO = 6_000;

    private final Handler relogio = new Handler(Looper.getMainLooper());
    private String servidor;
    private FrameLayout raiz;
    private WebView web;
    private Certificados certificados;
    private View abertura;
    private View semRede;
    private TextView semRedeTexto;
    private long comecouAbrir;
    private boolean falhou;
    private int quedas;
    private long primeiraQueda;

    /* ───────────── A vida do app ───────────── */

    @Override
    protected void onCreate(Bundle salvo) {
        super.onCreate(salvo);
        servidor = getString(R.string.servidor);
        certificados = new Certificados(this, new Certificados.Recusa() {
            @Override
            public void recusado(String url, boolean dataErrada) { semCertificado(url, dataErrada); }
        });
        raiz = new FrameLayout(this);
        raiz.setBackgroundColor(FUNDO);
        setContentView(raiz);
        esconderBarras();
        if (criarWeb()) abrirVision();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) {
            web.onResume();
            if (semRede == null) web.requestFocus();
        }
        if (semRede != null) tentarDeNovo();
    }

    @Override
    protected void onPause() {
        if (web != null) {
            // Saiu para o menu da TV: o vídeo para (e o progresso é guardado pela página).
            js("(function(){var v=document.querySelectorAll('video,audio');for(var i=0;i<v.length;i++)v[i].pause()})()");
            web.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        relogio.removeCallbacksAndMessages(null);
        tirarWeb();
        certificados.fechar();
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean temFoco) {
        super.onWindowFocusChanged(temFoco);
        if (temFoco) esconderBarras();
    }

    /** TV Box com barra de navegação de celular: o Vision ocupa a tela toda. */
    @SuppressWarnings("deprecation")
    private void esconderBarras() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    /* ───────────── O navegador interno ───────────── */

    private boolean criarWeb() {
        try {
            web = new WebView(this);
        } catch (Throwable t) { // TV Box sem o WebView, ou com ele sendo atualizado agora
            Log.e(TAG, "sem WebView", t);
            web = null;
            mostrarSemRede("Falta um componente nesta TV",
                    "Abra a loja de apps da TV, atualize o \"Android System WebView\" e abra o Vision de novo.");
            return false;
        }
        web.setBackgroundColor(FUNDO);
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        web.setHorizontalScrollBarEnabled(false);
        web.setVerticalScrollBarEnabled(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW); // canal de TV que só existe em http
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setTextZoom(100); // letra grande no sistema não desmonta as telas
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " VisionTV/" + versao());

        web.addJavascriptInterface(new Ponte(), "VisionApp");
        web.setWebViewClient(new Cliente());
        web.setWebChromeClient(new Cromo());
        raiz.addView(web, 0, cheia());
        return true;
    }

    private void tirarWeb() {
        if (web == null) return;
        raiz.removeView(web);
        web.stopLoading();
        web.destroy();
        web = null;
    }

    private void abrirVision() {
        falhou = false;
        comecouAbrir = SystemClock.uptimeMillis();
        mostrarAbertura();
        web.loadUrl(servidor);
        relogio.removeCallbacks(conferir);
        relogio.postDelayed(conferir, 400);
    }

    /** A abertura some quando a tela do Vision já está desenhada. */
    private final Runnable conferir = new Runnable() {
        @Override
        public void run() {
            if (web == null || falhou) return;
            web.evaluateJavascript("(function(){var r=document.getElementById('root');return r&&r.children.length?1:0})()", new ValueCallback<String>() {
                @Override
                public void onReceiveValue(String valor) {
                    if (falhou || abertura == null) return;
                    if ("1".equals(valor)) { pronto(); return; }
                    if (SystemClock.uptimeMillis() - comecouAbrir > LIMITE_ABRIR) {
                        falha("O Vision está demorando para abrir", "A internet da TV pode estar lenta. Tentando de novo…");
                        return;
                    }
                    relogio.postDelayed(conferir, 300);
                }
            });
        }
    };

    private void pronto() {
        Log.i(TAG, "pronto em " + (SystemClock.uptimeMillis() - comecouAbrir) + " ms");
        tirarSemRede();
        final View a = abertura;
        abertura = null;
        if (a != null) a.animate().alpha(0f).setDuration(260).withEndAction(new Runnable() {
            @Override
            public void run() { raiz.removeView(a); }
        });
        web.requestFocus();
    }

    private void js(String codigo) {
        if (web != null) web.evaluateJavascript(codigo, null);
    }

    /* ───────────── As teclas do controle ───────────── */

    /**
     * O Voltar não chega à página: o app pede ao Vision para voltar (fechar o
     * player, a janela, ir ao Início), e no Início é ele quem pede para sair.
     */
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        boolean apertou = e.getAction() == KeyEvent.ACTION_DOWN;
        if (k == KeyEvent.KEYCODE_BACK || k == KeyEvent.KEYCODE_ESCAPE || k == KeyEvent.KEYCODE_BUTTON_B) {
            if (e.getAction() == KeyEvent.ACTION_UP && !e.isCanceled()) voltar();
            return true;
        }
        if (semRede != null || web == null) return super.dispatchKeyEvent(e);
        String nome = null;
        switch (k) {
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
            case KeyEvent.KEYCODE_BUTTON_A:
                // OK de todo controle vira Enter, que a página entende (e segurar continua valendo).
                return super.dispatchKeyEvent(new KeyEvent(e.getDownTime(), e.getEventTime(), e.getAction(), KeyEvent.KEYCODE_ENTER,
                        e.getRepeatCount(), e.getMetaState(), e.getDeviceId(), 0, e.getFlags(), e.getSource()));
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_HEADSETHOOK: nome = "MediaPlayPause"; break;
            case KeyEvent.KEYCODE_MEDIA_PLAY: nome = "MediaPlay"; break;
            case KeyEvent.KEYCODE_MEDIA_PAUSE: nome = "MediaPause"; break;
            case KeyEvent.KEYCODE_MEDIA_STOP: nome = "MediaStop"; break;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
            case KeyEvent.KEYCODE_BUTTON_R1: nome = "MediaFastForward"; break;
            case KeyEvent.KEYCODE_MEDIA_REWIND:
            case KeyEvent.KEYCODE_BUTTON_L1: nome = "MediaRewind"; break;
            case KeyEvent.KEYCODE_MEDIA_NEXT: nome = "MediaTrackNext"; break;
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS: nome = "MediaTrackPrevious"; break;
            case KeyEvent.KEYCODE_CHANNEL_UP: nome = "ChannelUp"; break;
            case KeyEvent.KEYCODE_CHANNEL_DOWN: nome = "ChannelDown"; break;
            case KeyEvent.KEYCODE_MENU:
            case KeyEvent.KEYCODE_BUTTON_Y: nome = "ContextMenu"; break;
            default: return super.dispatchKeyEvent(e);
        }
        if (apertou) js("window.__visionTecla&&window.__visionTecla('" + nome + "'," + (e.getRepeatCount() > 0) + ")");
        return true;
    }

    private void voltar() {
        if (semRede != null || web == null || abertura != null) { finish(); return; }
        web.evaluateJavascript("(function(){if(window.__visionVoltar){window.__visionVoltar();return 1}return 0})()", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String valor) {
                if (!"1".equals(valor)) finish();
            }
        });
    }

    /* ───────────── Abertura e "sem internet" ───────────── */

    private FrameLayout.LayoutParams cheia() {
        return new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
    }

    /** Medida na área de 1920 x 1080 do Vision, em qualquer tela. */
    private int px(float n) {
        return Math.round(n * getResources().getDisplayMetrics().widthPixels / 1920f);
    }

    private void mostrarAbertura() {
        if (abertura != null || semRede != null) return;
        FrameLayout f = new FrameLayout(this);
        f.setBackgroundColor(FUNDO);
        ImageView marca = new ImageView(this);
        marca.setImageResource(R.drawable.marca);
        f.addView(marca, new FrameLayout.LayoutParams(px(260), px(260), Gravity.CENTER));
        marca.setAlpha(0f);
        marca.setScaleX(0.86f);
        marca.setScaleY(0.86f);
        marca.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(520);
        abertura = f;
        raiz.addView(f, cheia());
    }

    private void falha(String titulo, String texto) {
        if (falhou) return;
        falhou = true;
        mostrarSemRede(titulo, texto);
        relogio.removeCallbacks(tentar);
        relogio.postDelayed(tentar, TENTAR_DE_NOVO);
    }

    /** Só interessa o endereço do Vision: uma capa sem certificado apenas não aparece. */
    private void semCertificado(String url, boolean dataErrada) {
        if (url == null || abertura == null || !doVision(Uri.parse(url))) return;
        if (dataErrada) falha("A data da TV está errada", "Abra os ajustes da TV e ligue a data e hora automáticas. O Vision abre sozinho depois disso.");
        else falha("Não deu para abrir o Vision", "A conexão com o Vision não é segura nesta rede. Tente outro Wi-Fi.");
    }

    private final Runnable tentar = new Runnable() {
        @Override
        public void run() { tentarDeNovo(); }
    };

    private void tentarDeNovo() {
        relogio.removeCallbacks(tentar);
        if (web == null && !criarWeb()) return;
        // Por trás do aviso: ele só sai quando o Vision abrir de verdade.
        if (abertura == null) { abertura = new View(this); raiz.addView(abertura, 1, cheia()); }
        falhou = false;
        comecouAbrir = SystemClock.uptimeMillis();
        web.loadUrl(servidor);
        relogio.removeCallbacks(conferir);
        relogio.postDelayed(conferir, 600);
    }

    private void mostrarSemRede(String titulo, String texto) {
        if (semRede != null) {
            semRedeTexto.setText(texto);
            return;
        }
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setGravity(Gravity.CENTER);
        c.setBackgroundColor(FUNDO);
        ImageView marca = new ImageView(this);
        marca.setImageResource(R.drawable.marca);
        c.addView(marca, new LinearLayout.LayoutParams(px(150), px(150)));
        c.addView(letra(titulo, 46, Color.WHITE, true), margem(40));
        semRedeTexto = letra(texto, 29, 0xBFFFFFFF, false);
        semRedeTexto.setMaxWidth(px(1100));
        c.addView(semRedeTexto, margem(18));
        LinearLayout botoes = new LinearLayout(this);
        Button de_novo = botao("Tentar agora");
        de_novo.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                semRedeTexto.setText("Tentando…");
                tentarDeNovo();
            }
        });
        botoes.addView(de_novo);
        Button rede = botao("Abrir o Wi-Fi da TV");
        rede.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) { abrirRede(); }
        });
        LinearLayout.LayoutParams lado = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lado.leftMargin = px(24);
        botoes.addView(rede, lado);
        LinearLayout.LayoutParams baixo = margem(56);
        baixo.width = ViewGroup.LayoutParams.WRAP_CONTENT;
        c.addView(botoes, baixo);
        semRede = c;
        raiz.addView(c, cheia());
        de_novo.requestFocus();
    }

    private void tirarSemRede() {
        if (semRede == null) return;
        raiz.removeView(semRede);
        semRede = null;
        semRedeTexto = null;
    }

    private LinearLayout.LayoutParams margem(int cima) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = px(cima);
        p.gravity = Gravity.CENTER_HORIZONTAL;
        return p;
    }

    private TextView letra(String texto, int tamanho, int cor, boolean forte) {
        TextView t = new TextView(this);
        t.setText(texto);
        t.setTextColor(cor);
        t.setTextSize(TypedValue.COMPLEX_UNIT_PX, px(tamanho));
        t.setGravity(Gravity.CENTER);
        if (forte) t.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        return t;
    }

    private Button botao(String texto) {
        final Button b = new Button(this);
        b.setText(texto);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_PX, px(28));
        b.setTextColor(Color.WHITE);
        b.setPadding(px(44), px(18), px(44), px(20));
        StateListDrawable fundo = new StateListDrawable();
        fundo.addState(new int[]{android.R.attr.state_focused}, pilula(Color.WHITE));
        fundo.addState(new int[]{}, pilula(0x2BFFFFFF));
        b.setBackground(fundo);
        b.setStateListAnimator(null);
        b.setOnFocusChangeListener(new View.OnFocusChangeListener() {
            @Override
            public void onFocusChange(View v, boolean temFoco) { b.setTextColor(temFoco ? FUNDO : Color.WHITE); }
        });
        return b;
    }

    private GradientDrawable pilula(int cor) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(cor);
        d.setCornerRadius(px(60));
        return d;
    }

    private void abrirRede() {
        String[] telas = {Settings.ACTION_WIFI_SETTINGS, Settings.ACTION_WIRELESS_SETTINGS, Settings.ACTION_SETTINGS};
        for (String t : telas) {
            try {
                startActivity(new Intent(t));
                return;
            } catch (ActivityNotFoundException | SecurityException ex) { /* esta TV não tem essa tela: tenta a próxima */ }
        }
    }

    private String versao() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception ex) {
            return "1";
        }
    }

    private boolean doVision(Uri u) {
        Uri nosso = Uri.parse(servidor);
        return u != null && nosso.getHost() != null && nosso.getHost().equals(u.getHost()) && nosso.getPort() == u.getPort();
    }

    /* ───────────── O que a página pede ao app ───────────── */

    private class Ponte {
        @JavascriptInterface
        public String versao() { return MainActivity.this.versao(); }

        /** Marca e modelo da TV ("TCL Smart TV Pro"), para o nome do aparelho. */
        @JavascriptInterface
        public String aparelho() {
            String m = Build.MODEL == null ? "" : Build.MODEL;
            String f = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER;
            return m.toLowerCase().startsWith(f.toLowerCase()) ? m : f + " " + m;
        }

        @JavascriptInterface
        public void sair() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() { finish(); }
            });
        }

        /** Com o vídeo tocando a TV não apaga nem mostra o protetor de tela. */
        @JavascriptInterface
        public void telaAcesa(final boolean sim) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (sim) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }

        /** O teclado da TV, para o campo que a página acabou de focar. */
        @JavascriptInterface
        public void abrirTeclado() {
            relogio.postDelayed(new Runnable() {
                @Override
                public void run() {
                    if (web == null) return;
                    web.requestFocus();
                    InputMethodManager t = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                    if (t != null) t.showSoftInput(web, 0);
                }
            }, 120);
        }
    }

    private class Cliente extends WebViewClient {
        @Override
        @SuppressWarnings("deprecation")
        public boolean shouldOverrideUrlLoading(WebView v, String url) {
            // Só o Vision abre aqui; um link para fora não leva a TV embora dele.
            return !doVision(Uri.parse(url));
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest pedido, WebResourceError erro) {
            if (!pedido.isForMainFrame()) return;
            Log.w(TAG, "não abriu: " + erro.getErrorCode() + " " + erro.getDescription());
            falha("Sem internet na TV", "Confira o Wi-Fi ou o cabo de rede. O Vision abre sozinho quando a internet voltar.");
        }

        @Override
        public void onReceivedHttpError(WebView v, WebResourceRequest pedido, WebResourceResponse resposta) {
            if (!pedido.isForMainFrame() || resposta.getStatusCode() < 500) return;
            falha("O Vision já volta", "O servidor está se atualizando. Em instantes ele abre sozinho.");
        }

        @Override
        public void onReceivedSslError(WebView v, SslErrorHandler h, SslError erro) {
            certificados.decidir(h, erro);
        }

        /** O navegador interno caiu (TV com pouca memória): começa outro no lugar. */
        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detalhe) {
            Log.w(TAG, "o navegador interno caiu");
            if (v != web) return true;
            tirarWeb();
            long agora = SystemClock.uptimeMillis();
            if (agora - primeiraQueda > 60_000) { primeiraQueda = agora; quedas = 0; }
            if (++quedas > 3) { finish(); return true; }
            if (criarWeb()) abrirVision();
            return true;
        }
    }

    private class Cromo extends WebChromeClient {
        /** Sem isto os WebViews antigos desenham um "play" cinza antes do vídeo. */
        @Override
        public Bitmap getDefaultVideoPoster() {
            return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
        }

        @Override
        public void onPermissionRequest(PermissionRequest pedido) {
            // Vídeo protegido (canais com DRM) pode; câmera e microfone o app não usa.
            String[] r = pedido.getResources();
            if (doVision(pedido.getOrigin()) && r.length == 1 && PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID.equals(r[0])) pedido.grant(r);
            else pedido.deny();
        }

        /** O app já ocupa a tela toda: o vídeo fica na página, com o controle remoto dela. */
        @Override
        public void onShowCustomView(View vista, CustomViewCallback fechar) {
            fechar.onCustomViewHidden();
        }

        @Override
        public boolean onConsoleMessage(ConsoleMessage m) {
            if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR) Log.w(TAG, m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
            return true;
        }
    }
}
