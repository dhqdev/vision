package com.tekvosoft.vision.tv;

import android.content.Context;
import android.net.Uri;
import android.net.http.SslCertificate;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.SslErrorHandler;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.KeyStore;
import java.security.cert.Certificate;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.TrustManagerFactory;
import javax.net.ssl.X509TrustManager;

/**
 * As autoridades de certificado de hoje, para TVs que pararam no tempo.
 *
 * Um Android de antes da versão 7.1 não conhece a Let's Encrypt nem outras autoridades
 * novas: o Vision e as capas não abririam. A lista atual da Mozilla vai junto no app
 * (res/raw/raizes.pem, do pacote ca-certificates do Ubuntu: os arquivos de
 * /usr/share/ca-certificates/mozilla, um depois do outro).
 *
 * No Android 7 ou mais novo quem usa a lista é o próprio sistema (res/xml/rede.xml). Antes
 * disso o navegador interno pergunta ao app quando não reconhece um certificado, e aqui ele
 * é conferido por inteiro: a assinatura até uma autoridade da lista, o endereço e a data.
 * Nada passa sem essa conferência.
 */
final class Certificados {

    /** O que fazer quando o certificado não serve. */
    interface Recusa { void recusado(String url, boolean dataErrada); }

    private static final String TAG = "VisionTV";

    private final Context contexto;
    private final Recusa recusa;
    private final Handler tela = new Handler(Looper.getMainLooper());
    private final ExecutorService fora = Executors.newFixedThreadPool(3);
    /** Resposta por endereço e certificado; quem espera a mesma conferência fica na fila. */
    private final Map<String, Boolean> sabidos = new HashMap<>();
    private final Map<String, List<SslErrorHandler>> esperando = new HashMap<>();
    private final Map<String, X509Certificate> doMeio = new ConcurrentHashMap<>();
    private X509TrustManager confere;

    Certificados(Context c, Recusa recusa) {
        contexto = c.getApplicationContext();
        this.recusa = recusa;
        if (Build.VERSION.SDK_INT < 24) {
            fora.execute(new Runnable() {
                @Override
                public void run() { valerNosVideos(); }
            });
        }
    }

    void fechar() { fora.shutdown(); }

    /** No Android antigo quem baixa o vídeo é o sistema, com a conexão padrão do app. */
    private void valerNosVideos() {
        try {
            SSLContext s = SSLContext.getInstance("TLS");
            s.init(null, new TrustManager[]{conferente()}, null);
            HttpsURLConnection.setDefaultSSLSocketFactory(s.getSocketFactory());
        } catch (Exception e) {
            Log.w(TAG, "certificados: " + e);
        }
    }

    /** Chamado na tela, por WebViewClient.onReceivedSslError. */
    void decidir(final SslErrorHandler h, SslError erro) {
        final String url = erro.getUrl();
        final byte[] folha = folhaDe(erro.getCertificate());
        final String host = url == null ? null : Uri.parse(url).getHost();
        if (erro.getPrimaryError() != SslError.SSL_UNTRUSTED || folha == null || host == null) {
            h.cancel();
            int p = erro.getPrimaryError();
            recusa.recusado(url, p == SslError.SSL_DATE_INVALID || p == SslError.SSL_EXPIRED || p == SslError.SSL_NOTYETVALID);
            return;
        }
        final String chave = host + " " + java.util.Arrays.hashCode(folha);
        Boolean sabido = sabidos.get(chave);
        if (Boolean.TRUE.equals(sabido)) { h.proceed(); return; }
        List<SslErrorHandler> fila = esperando.get(chave);
        if (fila != null) { fila.add(h); return; }
        fila = new ArrayList<>();
        fila.add(h);
        if (fora.isShutdown()) { h.cancel(); return; }
        esperando.put(chave, fila);
        fora.execute(new Runnable() {
            @Override
            public void run() {
                String motivo = null;
                boolean data = false;
                try {
                    X509Certificate c = ler(folha);
                    Date agora = new Date();
                    data = agora.before(c.getNotBefore()) || agora.after(c.getNotAfter());
                    conferir(c, host);
                } catch (Exception e) {
                    motivo = String.valueOf(e);
                }
                final boolean serve = motivo == null, dataErrada = data;
                if (!serve) Log.w(TAG, "certificado recusado: " + host + ": " + motivo);
                tela.post(new Runnable() {
                    @Override
                    public void run() {
                        if (serve) sabidos.put(chave, true);
                        for (SslErrorHandler x : esperando.remove(chave)) { if (serve) x.proceed(); else x.cancel(); }
                        if (!serve) recusa.recusado(url, dataErrada);
                    }
                });
            }
        });
    }

    /** Lança uma exceção se o certificado não vale para o endereço. */
    private void conferir(X509Certificate folha, String host) throws Exception {
        if (!valePara(folha, host)) throw new Exception("é de outro endereço");
        folha.checkValidity();
        List<String> usos = folha.getExtendedKeyUsage();
        if (usos != null && !usos.contains("1.3.6.1.5.5.7.3.1") && !usos.contains("2.5.29.37.0")) throw new Exception("não é de um site");
        String tipo = "EC".equals(folha.getPublicKey().getAlgorithm()) ? "ECDHE_ECDSA" : "ECDHE_RSA";
        // O navegador só entrega o certificado do site: os do meio vêm de onde ele mesmo aponta.
        List<X509Certificate> cadeia = new ArrayList<>();
        cadeia.add(folha);
        while (true) {
            try {
                conferente().checkServerTrusted(cadeia.toArray(new X509Certificate[0]), tipo);
                return;
            } catch (java.security.cert.CertificateException e) {
                String onde = cadeia.size() > 4 ? null : quemAssinou(cadeia.get(cadeia.size() - 1));
                if (onde == null) throw e;
                X509Certificate c = doMeio.get(onde);
                if (c == null) doMeio.put(onde, c = ler(baixar(onde)));
                if (cadeia.contains(c)) throw e;
                cadeia.add(c);
            }
        }
    }

    /** As autoridades da TV e as da lista, juntas. */
    private synchronized X509TrustManager conferente() throws Exception {
        if (confere != null) return confere;
        KeyStore todas = KeyStore.getInstance(KeyStore.getDefaultType());
        todas.load(null, null);
        int n = 0;
        try (InputStream s = contexto.getResources().openRawResource(R.raw.raizes)) {
            for (Certificate c : CertificateFactory.getInstance("X.509").generateCertificates(s)) todas.setCertificateEntry("lista" + n++, c);
        }
        try {
            KeyStore daTv = KeyStore.getInstance("AndroidCAStore");
            daTv.load(null, null);
            for (String a : Collections.list(daTv.aliases())) if (a.startsWith("system:")) todas.setCertificateEntry("tv" + n++, daTv.getCertificate(a));
        } catch (Exception e) {
            Log.w(TAG, "autoridades da TV: " + e);
        }
        TrustManagerFactory f = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        f.init(todas);
        for (TrustManager t : f.getTrustManagers()) if (t instanceof X509TrustManager) confere = (X509TrustManager) t;
        if (confere == null) throw new Exception("sem conferente");
        return confere;
    }

    private static byte[] folhaDe(SslCertificate c) {
        Bundle b = c == null ? null : SslCertificate.saveState(c);
        return b == null ? null : b.getByteArray("x509-certificate");
    }

    private static X509Certificate ler(byte[] der) throws Exception {
        return (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(der));
    }

    /** O nome no certificado: igual, ou com um * no lugar da primeira parte. */
    private static boolean valePara(X509Certificate c, String host) throws Exception {
        String h = host.toLowerCase(Locale.ROOT);
        Collection<List<?>> nomes = c.getSubjectAlternativeNames();
        if (nomes == null) return false;
        for (List<?> n : nomes) {
            int tipo = (Integer) n.get(0);
            if ((tipo != 2 && tipo != 7) || !(n.get(1) instanceof String)) continue;
            String nome = ((String) n.get(1)).toLowerCase(Locale.ROOT);
            if (nome.equals(h)) return true;
            int ponto = h.indexOf('.');
            if (tipo == 2 && nome.startsWith("*.") && nome.indexOf('.', 2) > 0 && ponto > 0 && nome.substring(1).equals(h.substring(ponto))) return true;
        }
        return false;
    }

    /**
     * O endereço do certificado de quem assinou este (Authority Information Access, caIssuers):
     * o campo é o identificador 1.3.6.1.5.5.7.48.2 seguido do texto do endereço.
     */
    private static String quemAssinou(X509Certificate c) throws Exception {
        byte[] b = c.getExtensionValue("1.3.6.1.5.5.7.1.1");
        byte[] id = {0x06, 0x08, 0x2B, 0x06, 0x01, 0x05, 0x05, 0x07, 0x30, 0x02, (byte) 0x86};
        if (b == null) return null;
        busca:
        for (int i = 0; i + id.length + 1 < b.length; i++) {
            for (int j = 0; j < id.length; j++) if (b[i + j] != id[j]) continue busca;
            int inicio = i + id.length + 1, tamanho = b[inicio - 1];
            if (tamanho <= 0 || inicio + tamanho > b.length) continue;
            String u = new String(b, inicio, tamanho, "US-ASCII");
            if (u.startsWith("http://")) return u;
        }
        return null;
    }

    private static byte[] baixar(String onde) throws Exception {
        HttpURLConnection k = (HttpURLConnection) new URL(onde).openConnection();
        k.setConnectTimeout(8000);
        k.setReadTimeout(8000);
        try (InputStream s = k.getInputStream()) {
            ByteArrayOutputStream tudo = new ByteArrayOutputStream();
            byte[] p = new byte[4096];
            for (int n; (n = s.read(p)) > 0 && tudo.size() < 65536; ) tudo.write(p, 0, n);
            return tudo.toByteArray();
        } finally {
            k.disconnect();
        }
    }
}
