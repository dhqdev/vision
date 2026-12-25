/**
 * As peças da TV que telas do site usam no lugar das delas (a ficha, as fontes
 * dela, os controles e a legenda do player, os canais, o PIN). Ficam vazias fora da TV: quem preenche é o pacote da TV (telas.tsx).
 */
import type { ComponentType } from "react";
import type { DadosDoAoVivo, DadosDosCanais } from "./CanaisTv";
import type { DadosDosControles } from "./ControlesTv";
import type { DadosDaFicha } from "./FichaTv";
import type { DadosDasFontes } from "./FontesTv";
import type { DadosDaLegenda } from "./LegendaTv";
import type { DadosDoPin } from "./PinTv";

export const pecasDaTv: {
  Ficha?: ComponentType<DadosDaFicha>;
  Fontes?: ComponentType<DadosDasFontes>;
  Controles?: ComponentType<DadosDosControles>;
  Legenda?: ComponentType<DadosDaLegenda>;
  Canais?: ComponentType<DadosDosCanais>;
  AoVivo?: ComponentType<DadosDoAoVivo>;
  Pin?: ComponentType<DadosDoPin>;
} = {};
