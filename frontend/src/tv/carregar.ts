/**
 * As telas da TV ficam num pacote à parte, que só a TV baixa. O main.tsx espera
 * por ele e monta o AppTv no lugar do App.
 */
export const carregarTelasDaTv = () => import("./telas");
