#!/bin/bash
# Testa Certificados.java no computador: uma autoridade feita na hora assina certificados
# bons e ruins, e cada um tem de ser aceito ou recusado. O Android vira meia dúzia de classes
# de mentira. Precisa de javac e openssl.
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"; T="$(mktemp -d)"
trap 'kill "${servidor:-}" 2>/dev/null || true; rm -rf "$T"' EXIT
cd "$T"; mkdir -p android/{content/res,net/http,os,util,webkit} com/tekvosoft/vision/tv web
classe() { printf 'package %s;\n%s\n' "$2" "$3" > "$1"; }
classe android/content/Context.java android.content 'public class Context { public Context getApplicationContext(){return this;} public android.content.res.Resources getResources(){return new android.content.res.Resources();} }'
classe android/content/res/Resources.java android.content.res 'public class Resources { public java.io.InputStream openRawResource(int i){ try { return new java.io.FileInputStream("raizes.pem"); } catch (Exception e) { throw new RuntimeException(e); } } }'
classe android/net/Uri.java android.net 'public class Uri { java.net.URI u; public static Uri parse(String s){Uri x=new Uri();x.u=java.net.URI.create(s);return x;} public String getHost(){return u.getHost();} }'
classe android/net/http/SslCertificate.java android.net.http 'public class SslCertificate { public byte[] der; public static android.os.Bundle saveState(SslCertificate c){ android.os.Bundle b=new android.os.Bundle(); b.d=c.der; return b; } }'
classe android/net/http/SslError.java android.net.http 'public class SslError { public static final int SSL_NOTYETVALID=0,SSL_EXPIRED=1,SSL_IDMISMATCH=2,SSL_UNTRUSTED=3,SSL_DATE_INVALID=4; public int p=3; public String u; public SslCertificate c=new SslCertificate(); public int getPrimaryError(){return p;} public String getUrl(){return u;} public SslCertificate getCertificate(){return c;} }'
classe android/os/Build.java android.os 'public class Build { public static class VERSION { public static int SDK_INT=23; } }'
classe android/os/Bundle.java android.os 'public class Bundle { public byte[] d; public byte[] getByteArray(String k){return d;} }'
classe android/os/Looper.java android.os 'public class Looper { public static Looper getMainLooper(){return null;} }'
classe android/os/Handler.java android.os 'public class Handler { public Handler(Looper l){} public boolean post(Runnable r){ synchronized(Handler.class){ r.run(); } return true; } }'
classe android/util/Log.java android.util 'public class Log { public static int w(String t,String m){ System.out.println("      "+m); return 0; } }'
classe android/webkit/SslErrorHandler.java android.webkit 'public class SslErrorHandler { public final java.util.concurrent.SynchronousQueue<Boolean> r=new java.util.concurrent.SynchronousQueue<>(); void d(final boolean b){ new Thread(){ public void run(){ try { r.put(b); } catch (Exception e) {} } }.start(); } public void proceed(){d(true);} public void cancel(){d(false);} }'
classe com/tekvosoft/vision/tv/R.java com.tekvosoft.vision.tv 'class R { static class raw { static int raizes=1; } }'
cp "$AQUI/../src/com/tekvosoft/vision/tv/Certificados.java" "$AQUI/CertificadosTeste.java" com/tekvosoft/vision/tv/

# As autoridades: uma da lista, uma do meio (que só se acha pelo endereço no certificado) e uma intrusa.
python3 -c "
import http.server,functools,sys
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory='web'))
open('porta.tmp','w').write(str(s.server_port)); import os; os.rename('porta.tmp','porta'); s.serve_forever()" 2>/dev/null & servidor=$!
while [ ! -s porta ]; do sleep 0.1; done; BASE="http://127.0.0.1:$(cat porta)"
chave() { openssl ecparam -name prime256v1 -genkey -noout -out "$1.key" 2>/dev/null; }
# emitir <nome> <quem assina> <extensões> [início] [fim]
emitir() {
  local n="$1" por="$2" ext="$3"; shift 3; chave "$n"
  openssl req -new -key "$n.key" -subj "/CN=$n" -out "$n.csr" 2>/dev/null
  printf '%b\n' "$ext" > "$n.ext"
  if [ "$por" = - ]; then openssl x509 -req -in "$n.csr" -signkey "$n.key" -extfile "$n.ext" -days 30 -out "$n.pem" 2>/dev/null
  else   # "openssl ca" porque só ele escolhe a data de início e fim em toda versão
    : > lista; echo "$RANDOM$RANDOM" | sha256sum | cut -c1-16 > serie
    printf '[ca]\ndefault_ca=a\n[a]\ndatabase=lista\nserial=serie\nnew_certs_dir=.\ndefault_md=sha256\npolicy=p\n[p]\ncommonName=supplied\n' > ca.cnf
    openssl ca -batch -notext -config ca.cnf -in "$n.csr" -cert "$por.pem" -keyfile "$por.key" -extfile "$n.ext" \
      -startdate "${1:-20200101000000Z}" -enddate "${2:-20490101000000Z}" -out "$n.pem" 2>/dev/null
  fi
  openssl x509 -in "$n.pem" -outform DER -out "web/$n.cer"
}
CA='basicConstraints=critical,CA:true\nkeyUsage=critical,keyCertSign,cRLSign'
site() { echo "basicConstraints=CA:false\nextendedKeyUsage=${3:-serverAuth}\nsubjectAltName=$1\nauthorityInfoAccess=OCSP;URI:$BASE/ocsp,caIssuers;URI:$BASE/$2.cer"; }
emitir raiz - "$CA"; emitir intrusa - "$CA"
emitir meio raiz "$CA\nauthorityInfoAccess=caIssuers;URI:$BASE/raiz.cer"
emitir meio2 meio "$CA\nauthorityInfoAccess=caIssuers;URI:$BASE/meio.cer"
emitir bom meio "$(site DNS:vision.exemplo.com meio)"
emitir longo meio2 "$(site DNS:vision.exemplo.com meio2)"
emitir coringa meio "$(site 'DNS:*.exemplo.com' meio)"
emitir direto raiz "$(site DNS:vision.exemplo.com raiz)"
emitir falso intrusa "$(site DNS:vision.exemplo.com intrusa)"
emitir sozinho - "$(site DNS:vision.exemplo.com sozinho)"
emitir filho bom "$(site DNS:vision.exemplo.com bom)"             # assinado por um site, que não é autoridade
emitir cliente meio "$(site DNS:vision.exemplo.com meio clientAuth)"
emitir semonde meio "basicConstraints=CA:false\nsubjectAltName=DNS:vision.exemplo.com"
emitir vencido meio "$(site DNS:vision.exemplo.com meio)" 20200101000000Z 20210101000000Z
cat "$AQUI/../res/raw/raizes.pem" raiz.pem > raizes.pem
unset JAVA_TOOL_OPTIONS _JAVA_OPTIONS
javac -nowarn -encoding UTF-8 -d feitas $(find android com -name '*.java')
java -cp feitas com.tekvosoft.vision.tv.CertificadosTeste
