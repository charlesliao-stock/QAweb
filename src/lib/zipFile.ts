/**
 * 最小 ZIP 打包（零依賴、STORE 不壓縮）：
 * 批次匯出多支指標時，把每支指標的 Excel 檔包成一個 zip 下載。
 * 純函式、可在 node 單元測試；瀏覽器端以 Blob 下載。
 */

/** CRC-32（IEEE 802.3，多項式 0xEDB88320）。 */
const CRC_TABLE: number[] = (() => {
  const table: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table.push(c >>> 0);
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function u16(v: number): number[] {
  return [v & 0xff, (v >> 8) & 0xff];
}

function u32(v: number): number[] {
  return [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >> 24) & 0xff];
}

function dosDateTime(date: Date): { time: number; date: number } {
  const time =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((Math.floor(date.getSeconds() / 2)) & 0x1f);
  const d =
    (((date.getFullYear() - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0xf) << 5) |
    (date.getDate() & 0x1f);
  return { time, date: d };
}

/**
 * 將檔案包成 ZIP（STORE）。檔名重複時呼叫端應先改名；空陣列回傳只有
 * EOCD 的空 zip（呼叫端應先擋下空選取，不要產生空壓縮檔）。
 */
export function buildZip(
  files: { name: string; data: Uint8Array }[],
  now = new Date(),
): Uint8Array {
  const { time, date } = dosDateTime(now);
  const local: number[] = [];
  const central: number[] = [];
  let offset = 0;
  for (const file of files) {
    const nameBytes = new TextEncoder().encode(file.name);
    const crc = crc32(file.data);
    const localHeader = [
      ...u32(0x04034b50),
      ...u16(20),
      ...u16(0x0800), // UTF-8 檔名
      ...u16(0), // STORE
      ...u16(time),
      ...u16(date),
      ...u32(crc),
      ...u32(file.data.length),
      ...u32(file.data.length),
      ...u16(nameBytes.length),
      ...u16(0),
    ];
    local.push(...localHeader, ...nameBytes, ...file.data);
    central.push(
      ...u32(0x02014b50),
      ...u16(20),
      ...u16(20),
      ...u16(0x0800),
      ...u16(0),
      ...u16(time),
      ...u16(date),
      ...u32(crc),
      ...u32(file.data.length),
      ...u32(file.data.length),
      ...u16(nameBytes.length),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(0),
      ...u32(offset),
      ...nameBytes,
    );
    offset += localHeader.length + nameBytes.length + file.data.length;
  }
  const centralStart = offset;
  const centralSize = central.length;
  const eocd = [
    ...u32(0x06054b50),
    ...u16(0),
    ...u16(0),
    ...u16(files.length),
    ...u16(files.length),
    ...u32(centralSize),
    ...u32(centralStart),
    ...u16(0),
  ];
  return new Uint8Array([...local, ...central, ...eocd]);
}

/** 瀏覽器下載 zip（檔名由呼叫端決定）。 */
export function downloadZipFile(data: Uint8Array, filename: string) {
  const blob = new Blob([data as BlobPart], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
