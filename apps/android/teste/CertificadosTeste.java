package com.tekvosoft.vision.tv;

import android.content.Context;
import android.net.http.SslError;
import android.webkit.SslErrorHandler;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.concurrent.TimeUnit;

/** Os casos de testar.sh. */
public class CertificadosTeste {
    static Certificados c;
    static boolean data;
    static int erros;

    static void caso(String certificado, String endereco, int tipo, boolean serve, boolean porData) throws Exception {
        SslError e = new SslError();
        e.p = tipo;
        e.u = endereco;
        e.c.der = Files.readAllBytes(Paths.get("web", certificado + ".cer"));
        data = false;
        SslErrorHandler h = new SslErrorHandler();
        c.decidir(h, e);
        Boolean veio = h.r.poll(20, TimeUnit.SECONDS);
        Thread.sleep(50);
        boolean ok = veio != null && veio == serve && data == porData;
        if (!ok) erros++;
        System.out.println((ok ? "ok    " : "ERRO  ") + certificado + " em " + endereco + ": " + (veio == null ? "sem resposta" : veio ? "aceito" : "recusado"));
    }

    public static void main(String[] a) throws Exception {
        c = new Certificados(new Context(), new Certificados.Recusa() {
            @Override
            public void recusado(String url, boolean dataErrada) { data = dataErrada; }
        });
        String site = "https://vision.exemplo.com/";
        int n = SslError.SSL_UNTRUSTED;
        caso("bom", site, n, true, false);
        caso("bom", site + "outra", n, true, false);
        caso("longo", site, n, true, false);
        caso("direto", site, n, true, false);
        caso("coringa", site, n, true, false);
        caso("coringa", "https://exemplo.com/", n, false, false);
        caso("coringa", "https://a.b.exemplo.com/", n, false, false);
        caso("bom", "https://banco.com/", n, false, false);
        caso("falso", site, n, false, false);
        caso("sozinho", site, n, false, false);
        caso("filho", site, n, false, false);
        caso("cliente", site, n, false, false);
        caso("semonde", site, n, false, false);
        caso("vencido", site, n, false, true);
        caso("bom", site, SslError.SSL_IDMISMATCH, false, false);
        caso("bom", site, SslError.SSL_DATE_INVALID, false, true);
        System.out.println(erros == 0 ? "tudo certo" : erros + " erro(s)");
        System.exit(erros == 0 ? 0 : 1);
    }
}
