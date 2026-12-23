import { describe, expect, it } from "vitest";
import { PROVINCE, TARIFFE_ARCO, descrizioneSpedizione, fuoriMisuraArco, misuraColli, preventivoArco, preventivoTnt, prezzoCliente } from "./spedizione";

const collo = (pesoKg: number, l = 40, p = 30, h = 30, quanti = 1) => ({ quanti, pesoKg, lunghezzaCm: l, larghezzaCm: p, altezzaCm: h });
const euro = (voci: { importo: number }[]) => Math.round(voci.reduce((s, v) => s + v.importo, 0) * 100) / 100;

describe("spedizione: i listini dei due corrieri", () => {
  it("ogni provincia italiana ha la sua tariffa Arco", () => {
    expect(PROVINCE.length).toBe(108);   // 107 province + San Marino
    expect(TARIFFE_ARCO.NA).toBe(13.2); expect(TARIFFE_ARCO.RM).toBe(18.1); expect(TARIFFE_ARCO.MI).toBe(19.6);
    expect(TARIFFE_ARCO.LE).toBe(22.4); expect(TARIFFE_ARCO.CA).toBe(28.8); expect(TARIFFE_ARCO.AO).toBe(25.8);
  });
  it("TNT: lo scaglione giusto, a domicilio", () => {
    const m = misuraColli([collo(4, 20, 20, 20)]);   // scatola piccola: conta il peso vero
    expect(preventivoTnt(m, "RM").costo).toBe(9.73);          // fino a 5 kg
    expect(preventivoTnt(m, "PA").costo).toBe(12.66);         // Sicilia: Economy Express
    expect(preventivoTnt(misuraColli([collo(20)]), "MI").costo).toBe(12.32);
    expect(preventivoTnt(misuraColli([collo(20.5)]), "MI").costo).toBe(13.8);
    expect(preventivoTnt(misuraColli([collo(100)]), "MI").costo).toBe(34.49);
  });
  it("TNT: oltre 100 kg a scatti di 50, oltre 1000 a scatti di 500", () => {
    expect(preventivoTnt(misuraColli([collo(120)]), "MI").costo).toBe(54.04);      // 34,49 + 19,55
    expect(preventivoTnt(misuraColli([collo(151)]), "MI").costo).toBe(73.59);      // 34,49 + 2 × 19,55
    expect(preventivoTnt(misuraColli([collo(1000)]), "MI").costo).toBe(386.39);    // 34,49 + 18 × 19,55
    expect(preventivoTnt(misuraColli([collo(1200)]), "MI").costo).toBe(591.78);    // + 205,39
    expect(preventivoTnt(misuraColli([collo(120)]), "CA").costo).toBe(70.25);      // 44,83 + 25,42
  });
  it("TNT: conta il peso volumetrico (250 kg/m³) se supera quello vero", () => {
    const m = misuraColli([collo(5, 100, 50, 40)]);   // 0,2 m³ = 50 kg
    expect(preventivoTnt(m, "RM").pesoTassabileKg).toBe(50);
    expect(preventivoTnt(m, "RM").costo).toBe(18.71);
  });
  it("Arco: minimo 100 kg, tariffa per provincia, diritto fisso", () => {
    const leggero = preventivoArco(misuraColli([collo(25)]), "RM");
    expect(leggero.pesoTassabileKg).toBe(100);
    expect(leggero.costo).toBe(24.27);                // (18,10 + 3,00) + 15%
    expect(preventivoArco(misuraColli([collo(250)]), "NA").costo).toBe(41.4);   // (13,20 × 2,5 + 3) + 15%
    expect(preventivoArco(misuraColli([collo(250)]), "MI").costo).toBe(59.8);   // (19,60 × 2,5 + 3) + 15%
  });
  it("Arco: volume a 300 kg/m³ e piccoli colli da almeno 8 kg", () => {
    const m = misuraColli([collo(30, 200, 100, 100)]);   // 2 m³ = 600 kg
    expect(preventivoArco(m, "RM").pesoTassabileKg).toBe(600);
    expect(misuraColli([collo(2, 30, 20, 20, 20)]).pesoArcoKg).toBe(160);        // 20 colli da 2 kg → 8 kg l'uno
  });
  it("Arco: fuori misura e altezza oltre 2 metri", () => {
    expect(fuoriMisuraArco(200)).toEqual({ pct: 0, fisso: 0, alCosto: false });
    expect(fuoriMisuraArco(300)).toEqual({ pct: 0.5, fisso: 0, alCosto: false });
    expect(fuoriMisuraArco(350)).toEqual({ pct: 1, fisso: 50, alCosto: false });
    expect(fuoriMisuraArco(800).alCosto).toBe(true);
    // rotolo lungo 3 m da 40 kg per Roma: (18,10 + 50% (9,05) + 3,00) + 15%
    expect(preventivoArco(misuraColli([collo(40, 300, 30, 30)]), "RM").costo).toBe(34.67);
    // cassa alta 210 cm: +40%
    expect(preventivoArco(misuraColli([collo(40, 100, 50, 210)]), "RM").voci.some((v) => v.nome.includes("+40%"))).toBe(true);
  });
  it("il carburante è una percentuale sul trasporto; il diritto fisso Arco resta fuori", () => {
    const a = preventivoArco(misuraColli([collo(100)]), "RM", 10);
    expect(a.costo).toBe(26.35);        // 21,10 + 15% (3,17) + carburante 10% di 20,82 (2,08)
    expect(preventivoTnt(misuraColli([collo(4, 20, 20, 20)]), "RM", 10).costo).toBe(10.7);   // 9,73 + 0,97
    expect(euro(a.voci)).toBe(a.costo);
  });
  it("TNT: niente colli più lunghi di 200 cm", () => {
    expect(preventivoTnt(misuraColli([collo(20, 200, 20, 20)]), "RM").disponibile).toBe(true);
    const lungo = preventivoTnt(misuraColli([collo(20, 201, 20, 20)]), "RM");
    expect(lungo.disponibile).toBe(false);
    expect(lungo.avvisi[0]).toContain("200 cm");
    expect(preventivoTnt(misuraColli([collo(20, 50, 50, 210)]), "RM").disponibile).toBe(false);   // anche in altezza
    expect(preventivoArco(misuraColli([collo(20, 201, 20, 20)]), "RM").disponibile).toBe(true);
  });
  it("senza provincia o senza colli non si inventa un prezzo", () => {
    expect(preventivoArco(misuraColli([collo(10)]), "").disponibile).toBe(false);
    expect(preventivoArco(misuraColli([collo(10)]), "XX").disponibile).toBe(false);
    expect(preventivoTnt(misuraColli([]), "RM").disponibile).toBe(false);
    expect(preventivoTnt(misuraColli([collo(10)]), "SM").disponibile).toBe(false);
  });
  it("prezzo al cliente e testo del preventivo", () => {
    expect(prezzoCliente(21.1, 20)).toBe(25.32);
    expect(prezzoCliente(21.1, 0)).toBe(21.1);
    const d = descrizioneSpedizione("arco", misuraColli([collo(12.5, 40, 30, 30, 2)]), "Via Roma 1, 00100 Roma (RM)");
    expect(d.nome).toBe("Spedizione con corriere Arco Spedizioni");
    expect(d.dettagli).toBe("destinazione Via Roma 1, 00100 Roma (RM) · 2 colli · 25 kg");
  });
});
