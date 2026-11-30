import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  listZipEntries,
  parseCvmInfDiarioZip,
  parseCvmRegistryZipForCnpj,
} from "./cvm-funds-provider";

/**
 * Builds a valid ZIP buffer (stored or deflated, with optional bit-3 data descriptor)
 * for deterministic unit testing of our zero-dependency CVM ZIP parser.
 */
function buildSyntheticZip(
  files: Array<{
    name: string;
    content: string;
    compress?: boolean;
    useDataDescriptor?: boolean;
  }>
): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBuf = Buffer.from(f.name, "utf8");
    const rawBuf = Buffer.from(f.content, "latin1");
    const method = f.compress ? 8 : 0;
    const payload = f.compress ? deflateRawSync(rawBuf) : rawBuf;
    const flags = f.useDataDescriptor ? 0x0008 : 0x0000;

    // Local file header (30 bytes + name)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(flags, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(0, 14); // crc32 (not checked by inflateRaw)
    lfh.writeUInt32LE(f.useDataDescriptor ? 0 : payload.length, 18);
    lfh.writeUInt32LE(f.useDataDescriptor ? 0 : rawBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    localParts.push(lfh, nameBuf, payload);

    let dataDescLen = 0;
    if (f.useDataDescriptor) {
      const dd = Buffer.alloc(16);
      dd.writeUInt32LE(0x08074b50, 0);
      dd.writeUInt32LE(0, 4);
      dd.writeUInt32LE(payload.length, 8);
      dd.writeUInt32LE(rawBuf.length, 12);
      localParts.push(dd);
      dataDescLen = 16;
    }

    // Central directory header (46 bytes + name)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(flags, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt32LE(0, 16);
    cdh.writeUInt32LE(payload.length, 20);
    cdh.writeUInt32LE(rawBuf.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);

    centralParts.push(cdh, nameBuf);
    offset += 30 + nameBuf.length + payload.length + dataDescLen;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

describe("cvm-funds-provider ZIP & CSV parsers", () => {
  it("parses legacy ICVM 555 inf_diario CSV inside a deflated ZIP with data descriptor", async () => {
    const csv = [
      "TP_FUNDO;CNPJ_FUNDO;DT_COMPTC;VL_TOTAL;VL_QUOTA;VL_PATRIM_LIQ;CAPTC_DIA;RESG_DIA;NR_COTST",
      "FI;11.222.333/0001-81;2024-03-01;1000000;2.34567891;1000000;0;0;100",
      "FI;99.999.999/0001-99;2024-03-01;500000;5.00000000;500000;0;0;50",
      "FI;11.222.333/0001-81;2024-03-04;1010000;2.36123456;1010000;0;0;100",
    ].join("\n");

    const zip = buildSyntheticZip([
      {
        name: "inf_diario_fi_202403.csv",
        content: csv,
        compress: true,
        useDataDescriptor: true,
      },
    ]);

    expect(listZipEntries(zip)).toHaveLength(1);
    const rows = await parseCvmInfDiarioZip(zip, new Set(["11222333000181"]));

    expect(rows).toEqual([
      {
        cnpj: "11222333000181",
        subClassId: "",
        date: "2024-03-01",
        quotaValue: 2.34567891,
        netWorth: 1000000,
      },
      {
        cnpj: "11222333000181",
        subClassId: "",
        date: "2024-03-04",
        quotaValue: 2.36123456,
        netWorth: 1010000,
      },
    ]);
  });

  it("parses post-RCVM 175 inf_diario CSV with CNPJ_FUNDO_CLASSE and ID_SUBCLASSE", async () => {
    const csv = [
      "TP_FUNDO_CLASSE;CNPJ_FUNDO_CLASSE;ID_SUBCLASSE;DT_COMPTC;VL_TOTAL;VL_QUOTA;VL_PATRIM_LIQ;CAPTC_DIA;RESG_DIA;NR_COTST",
      "CLASSES - FIF;11.222.333/0001-81;;2026-11-03;2000000;3.12500000;2000000;0;0;200",
      "CLASSES - FIF;11.222.333/0001-81;SUB_A;2026-11-03;1000000;1.50000000;1000000;0;0;80",
    ].join("\r\n");

    const zip = buildSyntheticZip([
      { name: "inf_diario_fi_202611.csv", content: csv, compress: true },
    ]);

    const rows = await parseCvmInfDiarioZip(zip, new Set(["11222333000181"]));
    expect(rows).toEqual([
      {
        cnpj: "11222333000181",
        subClassId: "",
        date: "2026-11-03",
        quotaValue: 3.125,
        netWorth: 2000000,
      },
      {
        cnpj: "11222333000181",
        subClassId: "SUB_A",
        date: "2026-11-03",
        quotaValue: 1.5,
        netWorth: 1000000,
      },
    ]);
  });

  it("extracts official fund name and RCVM 175 subclasses from registro_fundo_classe.zip", async () => {
    const classeCsv = [
      "ID_Registro_Fundo;ID_Registro_Classe;CNPJ_Classe;Denominacao_Social;Situacao",
      "1;100;11.222.333/0001-81;ICATU PREVIDENCIA CONSERVADOR FIF RL;Em Funcionamento Normal",
    ].join("\n");
    const subclasseCsv = [
      "ID_Registro_Classe;ID_Subclasse;Codigo_CVM;Forma_Condominio;Denominacao_Social;Situacao",
      "100;SC_01;999;Aberto;SUBCLASSE EXECUTIVA;Em Funcionamento Normal",
      "100;SC_02;998;Aberto;SUBCLASSE CANCELADA;Cancelada",
    ].join("\n");

    const zip = buildSyntheticZip([
      { name: "registro_classe.csv", content: classeCsv, compress: true },
      { name: "registro_subclasse.csv", content: subclasseCsv, compress: false },
    ]);

    const info = await parseCvmRegistryZipForCnpj(zip, "11222333000181");
    expect(info.fundName).toBe("ICATU PREVIDENCIA CONSERVADOR FIF RL");
    expect(info.subClasses).toEqual([
      { id: "SC_01", name: "SUBCLASSE EXECUTIVA" },
    ]);
  });
});
