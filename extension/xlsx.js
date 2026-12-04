(() => {
  "use strict";

  const encoder = new TextEncoder();
  const xmlHeader = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const sheetNs = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const packageRelNs = "http://schemas.openxmlformats.org/package/2006/relationships";
  const documentRelNs = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const partType = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const maxWorkbookBytes = 128 * 1024 * 1024;
  const summaryHeaders = [
    "ФИО", "Должность", "Город", "Зарплата", "Опыт", "Последнее место работы",
    "Телефон", "Email", "Мессенджеры", "Резюме", "Статус контактов", "Статус резюме", "ID резюме",
  ];
  const sectionHeaders = ["Кандидат", "Раздел", "Часть", "Текст раздела", "ID резюме", "№ раздела"];
  const sheetNames = ["Резюме", "Разделы резюме"];
  const reportPaths = ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels",
    "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"];

  const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
    for (let bit = 0; bit < 8; bit++) {
      value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
    }
    return value;
  });

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  // XLSX is an Open Packaging Conventions ZIP. Stored entries avoid runtime dependencies.
  function zip(files) {
    const entries = Object.entries(files).map(([path, xml]) => ({
      name: encoder.encode(path),
      bytes: encoder.encode(xmlHeader + xml),
    }));
    const fileSize = entries.reduce((size, entry) => size + 30 + entry.name.length + entry.bytes.length, 0);
    const centralSize = entries.reduce((size, entry) => size + 46 + entry.name.length, 0);
    const size = fileSize + centralSize + 22;
    if (size > maxWorkbookBytes) throw new RangeError("Размер файла Excel превышает 128 МБ.");
    const result = new Uint8Array(size);
    const view = new DataView(result.buffer);
    const u16 = (position, value) => view.setUint16(position, value, true);
    const u32 = (position, value) => view.setUint32(position, value, true);
    const dosDate = 33; // 1980-01-01
    let offset = 0;
    let central = fileSize;

    for (const { name, bytes } of entries) {
      const checksum = crc32(bytes);

      // Local file header.
      u32(offset, 0x04034b50);
      u16(offset + 4, 10);
      u16(offset + 12, dosDate);
      u32(offset + 14, checksum);
      u32(offset + 18, bytes.length);
      u32(offset + 22, bytes.length);
      u16(offset + 26, name.length);
      result.set(name, offset + 30);
      result.set(bytes, offset + 30 + name.length);

      // Matching entry in the central directory.
      u32(central, 0x02014b50);
      u16(central + 4, 20);
      u16(central + 6, 10);
      u16(central + 14, dosDate);
      u32(central + 16, checksum);
      u32(central + 20, bytes.length);
      u32(central + 24, bytes.length);
      u16(central + 28, name.length);
      u32(central + 42, offset);
      result.set(name, central + 46);

      offset += 30 + name.length + bytes.length;
      central += 46 + name.length;
    }

    u32(central, 0x06054b50);
    u16(central + 8, entries.length);
    u16(central + 10, entries.length);
    u32(central + 12, centralSize);
    u32(central + 16, fileSize);
    return result;
  }

  function columnLabel(index) {
    let label = "";
    for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
      label = String.fromCharCode(65 + ((n - 1) % 26)) + label;
    }
    return label;
  }

  function escapeCellText(value) {
    return String(value ?? "")
      .slice(0, 32767)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/gu, "\uFFFD")
      .replace(/_x[0-9a-f]{4}_/gi, (match) => "_x005F_" + match.slice(1))
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\r/g, "&#13;");
  }

  function worksheet({ headers, rows, fixedWidths, wrap = [], freezeFirst = false }) {
    if (!headers.length || headers.length > 16384 || rows.length > 1048575) {
      throw new RangeError("Размер таблицы выходит за пределы Excel.");
    }

    const labels = headers.map((_, index) => columnLabel(index));
    const widths = fixedWidths ?? headers.map(title => Math.max(14, String(title).length + 6));
    const wrappedColumns = new Set(wrap);
    const table = [headers, ...rows].map((row, rowIndex) => {
      const number = rowIndex + 1;
      let lines = 1;
      const cells = labels.map((label, colIndex) => {
        const value = row[colIndex];
        if (value == null || value === "") return "";
        const text = String(value);
        if (!fixedWidths) {
          const firstLine = text.split(/[\r\n]/, 1)[0];
          widths[colIndex] = Math.min(62, Math.max(widths[colIndex], firstLine.length + 3));
        }
        let style = rowIndex === 0 ? ' s="1"' : "";
        if (rowIndex > 0 && wrappedColumns.has(colIndex)) {
          style = ' s="2"';
          const charsPerLine = Math.floor(widths[colIndex] * 0.82);
          const estimatedLines = text.split(/\r\n|\r|\n/).reduce(
            (sum, line) => sum + Math.max(1, Math.ceil(line.length / charsPerLine)), 0,
          );
          lines = Math.max(lines, estimatedLines);
        }
        if (typeof value === "number" && Number.isFinite(value)) {
          return `<c r="${label}${number}"${style}><v>${value}</v></c>`;
        }
        // Keep identifiers and website text as text, even when they look like formulas.
        return `<c r="${label}${number}"${style} t="inlineStr"><is><t xml:space="preserve">${escapeCellText(text)}</t></is></c>`;
      });
      const height = rowIndex === 0 ? 22 : Math.min(408, 14 * lines + 6);
      const rowFormat = rowIndex === 0 || lines > 1 ? ` ht="${height}" customHeight="1"` : "";
      return `<row r="${number}"${rowFormat}>${cells.join("")}</row>`;
    }).join("");
    const columns = widths.map((width, index) => {
      const number = index + 1;
      return `<col min="${number}" max="${number}" width="${width}" customWidth="1"/>`;
    }).join("");
    const range = `A1:${labels.at(-1)}${rows.length + 1}`;
    const pane = freezeFirst ? "bottomRight" : "bottomLeft";
    const corner = freezeFirst ? "B2" : "A2";
    const horizontal = freezeFirst ? 'xSplit="1" ' : "";
    return `<worksheet xmlns="${sheetNs}">
        <dimension ref="${range}"/>
        <sheetViews><sheetView showGridLines="0" workbookViewId="0">
          <pane ${horizontal}ySplit="1" topLeftCell="${corner}" activePane="${pane}" state="frozen"/>
          <selection pane="${pane}" activeCell="${corner}" sqref="${corner}"/>
        </sheetView></sheetViews>
        <sheetFormatPr defaultRowHeight="16"/>
        <cols>${columns}</cols>
        <sheetData>${table}</sheetData>
        <autoFilter ref="${range}"/>
      </worksheet>`;
  }

  function packageWorkbook(sheets) {
    const sheetParts = {};
    const overrides = [];
    const references = [];
    const relationships = [];
    for (const [index, sheet] of sheets.entries()) {
      const number = index + 1;
      const target = `worksheets/sheet${number}.xml`;
      const path = `xl/${target}`;
      sheetParts[path] = worksheet(sheet);
      overrides.push(`<Override PartName="/${path}" ContentType="${partType}.worksheet+xml"/>`);
      references.push(`<sheet name="${sheet.name}" sheetId="${number}" r:id="rId${number}"/>`);
      relationships.push(`<Relationship Id="rId${number}" Type="${documentRelNs}/worksheet" Target="${target}"/>`);
    }

    return zip({
      "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
        <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
        <Default Extension="xml" ContentType="application/xml"/>
        <Override PartName="/xl/workbook.xml" ContentType="${partType}.sheet.main+xml"/>
        ${overrides.join("")}
        <Override PartName="/xl/styles.xml" ContentType="${partType}.styles+xml"/>
      </Types>`,
      "_rels/.rels": `<Relationships xmlns="${packageRelNs}">
        <Relationship Id="rId1" Type="${documentRelNs}/officeDocument" Target="xl/workbook.xml"/>
      </Relationships>`,
      "xl/workbook.xml": `<workbook xmlns="${sheetNs}" xmlns:r="${documentRelNs}">
        <bookViews><workbookView activeTab="0"/></bookViews>
        <sheets>${references.join("")}</sheets>
      </workbook>`,
      "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${packageRelNs}">
        ${relationships.join("")}
        <Relationship Id="rId${sheets.length + 1}" Type="${documentRelNs}/styles" Target="styles.xml"/>
      </Relationships>`,
      "xl/styles.xml": `<styleSheet xmlns="${sheetNs}">
        <fonts count="2">
          <font><sz val="10"/><color rgb="FF182230"/><name val="Arial"/></font>
          <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
        </fonts>
        <fills count="3">
          <fill><patternFill patternType="none"/></fill>
          <fill><patternFill patternType="gray125"/></fill>
          <fill><patternFill patternType="solid"><fgColor rgb="FF27354B"/><bgColor indexed="64"/></patternFill></fill>
        </fills>
        <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
        <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
        <cellXfs count="3">
          <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>
          <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
          <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
        </cellXfs>
        <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
      </styleSheet>`,
      ...sheetParts,
    });
  }

  function makeWorkbook(headers, rows) {
    return packageWorkbook([{ name: "Контакты", headers, rows }]);
  }

  // A shorter chunk than Excel's 32767-character limit keeps wrapped rows readable.
  function sectionParts(value) {
    const text = String(value ?? "");
    const parts = [];
    for (let start = 0; start < text.length;) {
      const window = text.slice(start, start + 1200);
      let length = window.length;
      let line = 0;
      for (const match of window.matchAll(/\r\n|\r|\n/g)) {
        if (++line === 10) {
          length = match.index + match[0].length;
          break;
        }
      }
      if (length === 1200 && start + length < text.length) {
        const space = window.slice(1000).search(/\s/);
        if (space !== -1) length = 1000 + space + 1;
      }
      let end = start + length;
      if (/[\uD800-\uDBFF]/.test(text[end - 1]) && /[\uDC00-\uDFFF]/.test(text[end])) end -= 1;
      parts.push(text.slice(start, end));
      start = end;
    }
    return parts.length ? parts : [""];
  }

  function makeReport(records) {
    const summaryRows = [];
    const sectionRows = [];
    for (const record of records) {
      const fields = Array.from({ length: 10 }, (_, index) => String(record.summary?.[index] ?? ""));
      fields[9] = String(record.url || fields[9]);
      summaryRows.push([...fields, String(record.contactStatus ?? ""), String(record.detailStatus ?? ""), String(record.id)]);
      const candidate = fields[0] || fields[1] || String(record.id);
      for (const [sectionIndex, section] of (record.sections ?? []).entries()) {
        for (const [partIndex, text] of sectionParts(section.text).entries()) {
          sectionRows.push([candidate, String(section.title ?? ""), partIndex + 1, text, String(record.id), sectionIndex + 1]);
        }
      }
    }
    return packageWorkbook([
      { name: sheetNames[0], headers: summaryHeaders, rows: summaryRows,
        fixedWidths: [29, 36, 22, 17, 20, 41, 23, 33, 36, 52, 25, 25, 43],
        wrap: [0, 1, 2, 5, 6, 7, 8, 10, 11], freezeFirst: true },
      { name: sheetNames[1], headers: sectionHeaders, rows: sectionRows,
        fixedWidths: [31, 31, 10, 92, 43, 13], wrap: [0, 1, 3], freezeFirst: true },
    ]);
  }

  function incompatibleReport() {
    return new Error("Выберите исходный файл Excel, скачанный из этой версии расширения. Файлы, пересохранённые в Excel, могут иметь другой формат.");
  }

  // Read only the fixed, uncompressed package written by makeReport.
  function unpackReport(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (bytes.length < 22 || bytes.length > maxWorkbookBytes) throw incompatibleReport();
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = offset => view.getUint16(offset, true);
    const u32 = offset => view.getUint32(offset, true);
    const end = bytes.length - 22;
    const count = reportPaths.length;
    if (u32(end) !== 0x06054b50 || u32(end + 4) !== 0 || u16(end + 8) !== count ||
        u16(end + 10) !== count || u16(end + 20) !== 0) throw incompatibleReport();
    let directory = u32(end + 16);
    const directoryStart = directory;
    if (directory + u32(end + 12) !== end) throw incompatibleReport();

    const decoder = new TextDecoder("utf-8", { fatal: true });
    const files = new Map();
    let local = 0;
    for (const name of reportPaths) {
      if (local + 30 > directoryStart || directory + 46 > end ||
          u32(local) !== 0x04034b50 || u32(directory) !== 0x02014b50 ||
          u32(local + 6) !== 0 || u32(directory + 8) !== 0 ||
          u16(local + 28) !== 0 || u32(directory + 30) !== 0 ||
          u32(directory + 42) !== local) throw incompatibleReport();
      const length = u32(local + 18);
      const nameLength = u16(local + 26);
      const start = local + 30 + nameLength;
      const nextLocal = start + length;
      const nextDirectory = directory + 46 + nameLength;
      const checksum = u32(local + 14);
      if (nameLength !== name.length || nextLocal > directoryStart || nextDirectory > end ||
          u16(directory + 28) !== nameLength || length !== u32(local + 22) ||
          length !== u32(directory + 20) || length !== u32(directory + 24) || checksum !== u32(directory + 16) ||
          decoder.decode(bytes.subarray(local + 30, start)) !== name ||
          decoder.decode(bytes.subarray(directory + 46, nextDirectory)) !== name) throw incompatibleReport();
      const content = bytes.subarray(start, nextLocal);
      if (crc32(content) !== checksum) throw incompatibleReport();
      if (name.startsWith("xl/worksheets/") || name === "xl/workbook.xml") files.set(name, decoder.decode(content));
      local = nextLocal;
      directory = nextDirectory;
    }
    if (local !== directoryStart || directory !== end) throw incompatibleReport();
    return files;
  }

  function parsePart(xml, rootName) {
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw incompatibleReport();
    const part = new DOMParser().parseFromString(xml, "application/xml");
    const root = part.documentElement;
    if (root?.localName !== rootName || root.namespaceURI !== sheetNs) throw incompatibleReport();
    return root;
  }

  function readWorksheet(xml, headers, numberColumns = new Set()) {
    const root = parsePart(xml, "worksheet");
    const table = root.getElementsByTagNameNS(sheetNs, "sheetData")[0];
    if (!table?.children.length) throw incompatibleReport();
    const columns = new Map(headers.map((_, index) => [columnLabel(index), index]));
    const rows = Array.from(table.children, (row, rowIndex) => {
      const number = String(rowIndex + 1);
      if (row.localName !== "row" || row.getAttribute("r") !== number) throw incompatibleReport();
      const values = Array(headers.length).fill("");
      const occupied = new Set();
      for (const cell of row.children) {
        const reference = /^([A-Z]+)(\d+)$/.exec(cell.getAttribute("r") ?? "");
        const index = columns.get(reference?.[1]);
        if (cell.localName !== "c" || reference?.[2] !== number || index == null ||
            occupied.has(index) || cell.children.length !== 1) throw incompatibleReport();
        occupied.add(index);
        const value = cell.firstElementChild;
        if (cell.getAttribute("t") === "inlineStr" && value.localName === "is" && value.children.length === 1 &&
            value.firstElementChild.localName === "t" && !value.firstElementChild.children.length) {
          values[index] = value.textContent.replace(/_x005F_(x[0-9a-f]{4}_)/gi, "_$1");
        } else if (rowIndex > 0 && numberColumns.has(index) && cell.getAttribute("t") == null &&
            value.localName === "v" && !value.children.length && /^[1-9]\d{0,6}$/.test(value.textContent)) {
          values[index] = Number(value.textContent);
        } else {
          throw incompatibleReport();
        }
      }
      return values;
    });
    const header = rows.shift();
    if (headers.some((label, index) => header[index] !== label)) throw incompatibleReport();
    return rows;
  }

  function validResumeUrl(value, id) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && /^(?:[a-z0-9-]+\.)*hh\.kz$/i.test(url.hostname) &&
        !url.port && !url.username && !url.password && url.pathname === `/resume/${id}`;
    } catch {
      return false;
    }
  }

  function readReport(input) {
    try {
      const files = unpackReport(input);
      const workbook = parsePart(files.get("xl/workbook.xml"), "workbook");
      const names = [...workbook.getElementsByTagNameNS(sheetNs, "sheet")].map(sheet => sheet.getAttribute("name"));
      if (names.length !== sheetNames.length || sheetNames.some((name, index) => name !== names[index])) throw incompatibleReport();
      const summary = readWorksheet(files.get("xl/worksheets/sheet1.xml"), summaryHeaders);
      const details = readWorksheet(files.get("xl/worksheets/sheet2.xml"), sectionHeaders, new Set([2, 5]));
      const records = new Map();
      for (const row of summary) {
        const [url, contactStatus, detailStatus, id] = row.slice(9);
        if (!/^[A-Za-z0-9_-]{1,60}$/.test(id) || records.has(id) || !validResumeUrl(url, id)) throw incompatibleReport();
        records.set(id, { id, url, summary: row.slice(0, 10), contactStatus, detailStatus, sections: [] });
      }
      for (const [, title, partNumber, text, id, sectionNumber] of details) {
        const record = records.get(id);
        if (!record || !Number.isInteger(partNumber) || !Number.isInteger(sectionNumber)) throw incompatibleReport();
        if (sectionNumber === record.sections.length + 1 && partNumber === 1) record.sections.push({ title, parts: [] });
        const section = record.sections[sectionNumber - 1];
        if (!section || section.title !== title || section.parts.length + 1 !== partNumber) throw incompatibleReport();
        section.parts.push(text);
      }
      return [...records.values()].map(record => ({
        ...record,
        sections: record.sections.map(section => ({ title: section.title, text: section.parts.join("") })),
      }));
    } catch {
      throw incompatibleReport();
    }
  }

  globalThis.hhXlsx = { makeWorkbook, makeReport, readReport };
})();
