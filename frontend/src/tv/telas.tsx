/** As telas da TV, num pacote só (ver carregar.ts). */
import "../styles/tv.css";
import "../styles/tv-ficha.css";
import "../styles/tv-player.css";
import "../styles/tv-canais.css";
import "../styles/tv-ajustes.css";
import "../styles/tv-epoca.css";
import "../styles/tv-caminhos.css";
import "../styles/tv-movimento.css";

export { AppTv } from "./AppTv";
import { AoVivoTv, CanaisTv } from "./CanaisTv";
import { ControlesTv } from "./ControlesTv";
import { FichaTv } from "./FichaTv";
import { FontesTv } from "./FontesTv";
import { LegendaTv } from "./LegendaTv";
import { aplicarMovimento } from "./movimento";
import { PinTv } from "./PinTv";
import { pecasDaTv } from "./pecas";

pecasDaTv.AoVivo = AoVivoTv;
pecasDaTv.Canais = CanaisTv;
pecasDaTv.Controles = ControlesTv;
pecasDaTv.Ficha = FichaTv;
pecasDaTv.Fontes = FontesTv;
pecasDaTv.Legenda = LegendaTv;
pecasDaTv.Pin = PinTv;

aplicarMovimento();
