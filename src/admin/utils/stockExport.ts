import type { Borders, Fill, Font, Workbook, Worksheet } from 'exceljs';
import type { Product } from '../../types/product';
import { getUnitPrice, toLocalDateString, type DiscountRates } from './posUtils';

/** Mismo umbral que la grilla de stock: con 1 a 5 unidades el producto está "Crítico". */
export const LOW_STOCK_THRESHOLD = 5;

export type StockStatus = 'Agotado' | 'Crítico' | 'OK';

export const getStockStatus = (stock: number): StockStatus => {
  if (stock <= 0) return 'Agotado';
  if (stock <= LOW_STOCK_THRESHOLD) return 'Crítico';
  return 'OK';
};

export interface StockExportFilters {
  search?: string;
  category?: string;
  supplier?: string;
}

export interface StockGroupSummary {
  name: string;
  products: number;
  units: number;
  value: number;
  soldOut: number;
  critical: number;
}

export interface StockSummary {
  products: number;
  units: number;
  value: number;
  soldOut: number;
  critical: number;
  ok: number;
  visible: number;
  hidden: number;
  byCategory: StockGroupSummary[];
  byProvider: StockGroupSummary[];
}

const categoryOf = (p: Product) => p.categories?.name || p.category || 'Sin categoría';
const providerOf = (p: Product) => p.providers?.name || p.supplier || 'Sin proveedor';
const stockOf = (p: Product) => Math.max(0, p.stock || 0);

const groupBy = (products: Product[], keyOf: (p: Product) => string): StockGroupSummary[] => {
  const groups = new Map<string, StockGroupSummary>();
  for (const p of products) {
    const name = keyOf(p);
    const g = groups.get(name) ?? { name, products: 0, units: 0, value: 0, soldOut: 0, critical: 0 };
    const status = getStockStatus(p.stock || 0);
    g.products += 1;
    g.units += stockOf(p);
    g.value += stockOf(p) * (p.price || 0);
    if (status === 'Agotado') g.soldOut += 1;
    if (status === 'Crítico') g.critical += 1;
    groups.set(name, g);
  }
  return [...groups.values()].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
};

/** Totales del inventario; el valor se calcula a precio de lista (stock × precio). */
export const summarizeStock = (products: Product[]): StockSummary => {
  const statuses = products.map(p => getStockStatus(p.stock || 0));
  return {
    products: products.length,
    units: products.reduce((sum, p) => sum + stockOf(p), 0),
    value: products.reduce((sum, p) => sum + stockOf(p) * (p.price || 0), 0),
    soldOut: statuses.filter(s => s === 'Agotado').length,
    critical: statuses.filter(s => s === 'Crítico').length,
    ok: statuses.filter(s => s === 'OK').length,
    visible: products.filter(p => p.isVisible).length,
    hidden: products.filter(p => !p.isVisible).length,
    byCategory: groupBy(products, categoryOf),
    byProvider: groupBy(products, providerOf),
  };
};

// ---------------------------------------------------------------------------
// Estilos (paleta de la marca)
// ---------------------------------------------------------------------------

const COLORS = {
  brown: 'FF3D2C23',
  green: 'FF55633D',
  accent: 'FF8B7355',
  cream: 'FFF7F5EE',
  zebra: 'FFFBFAF6',
  border: 'FFE2DCCF',
  muted: 'FF7A6A5C',
  white: 'FFFFFFFF',
  redBg: 'FFFEE2E2', redText: 'FF991B1B',
  amberBg: 'FFFEF3C7', amberText: 'FF92400E',
  greenBg: 'FFDCFCE7', greenText: 'FF166534',
  slateBg: 'FFF1F5F9', slateText: 'FF475569',
};

const MONEY = '"$"#,##0';
const INTEGER = '#,##0';

const solid = (argb: string): Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const thinBorder = (argb = COLORS.border): Partial<Borders> => ({
  top: { style: 'thin', color: { argb } },
  bottom: { style: 'thin', color: { argb } },
  left: { style: 'thin', color: { argb } },
  right: { style: 'thin', color: { argb } },
});
const font = (extra: Partial<Font> = {}): Partial<Font> => ({ name: 'Calibri', size: 11, color: { argb: COLORS.brown }, ...extra });

const STATUS_STYLE: Record<StockStatus, { bg: string; text: string; label: string }> = {
  Agotado: { bg: COLORS.redBg, text: COLORS.redText, label: '⛔ Agotado' },
  Crítico: { bg: COLORS.amberBg, text: COLORS.amberText, label: '⚠ Crítico' },
  OK: { bg: COLORS.greenBg, text: COLORS.greenText, label: '✔ OK' },
};

/** Banda de título que ocupa `width` columnas: nombre del reporte + subtítulo con fecha. */
const addTitle = (ws: Worksheet, width: number, title: string, subtitle: string) => {
  ws.mergeCells(1, 1, 1, width);
  const t = ws.getCell(1, 1);
  t.value = title;
  t.font = font({ size: 18, bold: true, color: { argb: COLORS.white } });
  t.fill = solid(COLORS.green);
  t.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(1).height = 34;

  ws.mergeCells(2, 1, 2, width);
  const s = ws.getCell(2, 1);
  s.value = subtitle;
  s.font = font({ italic: true, color: { argb: COLORS.white } });
  s.fill = solid(COLORS.accent);
  s.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(2).height = 20;
};

const styleHeaderRow = (ws: Worksheet, rowNumber: number, fromCol: number, toCol: number) => {
  const row = ws.getRow(rowNumber);
  row.height = 24;
  for (let c = fromCol; c <= toCol; c++) {
    const cell = row.getCell(c);
    cell.font = font({ bold: true, color: { argb: COLORS.white } });
    cell.fill = solid(COLORS.brown);
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = thinBorder(COLORS.brown);
  }
};

const styleBodyCell = (ws: Worksheet, rowNumber: number, col: number, zebra: boolean) => {
  const cell = ws.getRow(rowNumber).getCell(col);
  cell.font = font();
  cell.border = thinBorder();
  cell.alignment = { vertical: 'middle', ...cell.alignment };
  if (zebra) cell.fill = solid(COLORS.zebra);
  return cell;
};

const styleStatusCell = (ws: Worksheet, rowNumber: number, col: number, status: StockStatus) => {
  const cell = ws.getRow(rowNumber).getCell(col);
  const st = STATUS_STYLE[status];
  cell.value = st.label;
  cell.fill = solid(st.bg);
  cell.font = font({ bold: true, color: { argb: st.text } });
  cell.alignment = { vertical: 'middle', horizontal: 'center' };
};

const styleTotalRow = (ws: Worksheet, rowNumber: number, fromCol: number, toCol: number) => {
  const row = ws.getRow(rowNumber);
  row.height = 22;
  for (let c = fromCol; c <= toCol; c++) {
    const cell = row.getCell(c);
    cell.font = font({ bold: true });
    cell.fill = solid(COLORS.cream);
    cell.border = { ...thinBorder(), top: { style: 'medium', color: { argb: COLORS.brown } } };
    cell.alignment = { vertical: 'middle', ...cell.alignment };
  }
};

const colLetter = (n: number) => {
  let s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
};

// ---------------------------------------------------------------------------
// Hojas
// ---------------------------------------------------------------------------

const describeFilters = (filters: StockExportFilters) => {
  const parts = [
    filters.category && `Categoría: ${filters.category}`,
    filters.supplier && `Proveedor: ${filters.supplier}`,
    filters.search?.trim() && `Búsqueda: "${filters.search.trim()}"`,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Sin filtros (inventario completo)';
};

const addSummarySheet = (wb: Workbook, summary: StockSummary, subtitle: string, filters: StockExportFilters) => {
  const ws = wb.addWorksheet('Resumen', { views: [{ showGridLines: false }], properties: { tabColor: { argb: COLORS.green } } });
  ws.columns = [{ width: 30 }, { width: 14 }, { width: 14 }, { width: 20 }, { width: 13 }, { width: 13 }];
  addTitle(ws, 6, 'El Terruño · Inventario y Stock', subtitle);

  ws.getCell('A3').value = `Filtros aplicados: ${describeFilters(filters)}`;
  ws.getCell('A3').font = font({ size: 10, color: { argb: COLORS.muted } });
  ws.mergeCells('A3:F3');

  // Indicadores: dos filas de tarjetas (etiqueta arriba, número grande abajo)
  const kpis: { label: string; value: number; format: string; color: string; bg: string }[][] = [
    [
      { label: 'Productos', value: summary.products, format: INTEGER, color: COLORS.brown, bg: COLORS.cream },
      { label: 'Unidades en stock', value: summary.units, format: INTEGER, color: COLORS.brown, bg: COLORS.cream },
      { label: 'Valor del inventario', value: summary.value, format: MONEY, color: COLORS.green, bg: COLORS.cream },
    ],
    [
      { label: 'Agotados', value: summary.soldOut, format: INTEGER, color: COLORS.redText, bg: COLORS.redBg },
      { label: `Críticos (≤ ${LOW_STOCK_THRESHOLD} u.)`, value: summary.critical, format: INTEGER, color: COLORS.amberText, bg: COLORS.amberBg },
      { label: 'Con stock OK', value: summary.ok, format: INTEGER, color: COLORS.greenText, bg: COLORS.greenBg },
    ],
  ];
  let r = 5;
  for (const line of kpis) {
    line.forEach((kpi, i) => {
      const col = i * 2 + 1;
      ws.mergeCells(r, col, r, col + 1);
      ws.mergeCells(r + 1, col, r + 1, col + 1);
      const label = ws.getCell(r, col);
      label.value = kpi.label.toUpperCase();
      label.font = font({ size: 9, bold: true, color: { argb: COLORS.muted } });
      label.alignment = { horizontal: 'center', vertical: 'bottom' };
      label.fill = solid(kpi.bg);
      const value = ws.getCell(r + 1, col);
      value.value = kpi.value;
      value.numFmt = kpi.format;
      value.font = font({ size: 20, bold: true, color: { argb: kpi.color } });
      value.alignment = { horizontal: 'center', vertical: 'middle' };
      value.fill = solid(kpi.bg);
    });
    ws.getRow(r).height = 20;
    ws.getRow(r + 1).height = 34;
    r += 3;
  }

  ws.getCell(r, 1).value = `Visibles en la tienda: ${summary.visible}   ·   Ocultos: ${summary.hidden}`;
  ws.getCell(r, 1).font = font({ size: 10, color: { argb: COLORS.muted } });
  ws.mergeCells(r, 1, r, 6);
  r += 2;

  const addGroupTable = (title: string, firstCol: string, groups: StockGroupSummary[]) => {
    ws.mergeCells(r, 1, r, 6);
    const t = ws.getCell(r, 1);
    t.value = title;
    t.font = font({ size: 13, bold: true, color: { argb: COLORS.green } });
    t.border = { bottom: { style: 'medium', color: { argb: COLORS.green } } };
    r += 1;
    ws.getRow(r).values = [firstCol, 'Productos', 'Unidades', 'Valor stock', 'Agotados', 'Críticos'];
    styleHeaderRow(ws, r, 1, 6);
    const first = r + 1;
    groups.forEach((g, i) => {
      r += 1;
      ws.getRow(r).values = [g.name, g.products, g.units, g.value, g.soldOut, g.critical];
      for (let c = 1; c <= 6; c++) styleBodyCell(ws, r, c, i % 2 === 1);
      ws.getCell(r, 2).numFmt = INTEGER;
      ws.getCell(r, 3).numFmt = INTEGER;
      ws.getCell(r, 4).numFmt = MONEY;
      if (g.soldOut > 0) ws.getCell(r, 5).font = font({ bold: true, color: { argb: COLORS.redText } });
      if (g.critical > 0) ws.getCell(r, 6).font = font({ bold: true, color: { argb: COLORS.amberText } });
    });
    const last = r;
    r += 1;
    const sum = (col: string, result: number) => (groups.length ? { formula: `SUM(${col}${first}:${col}${last})`, result } : 0);
    ws.getRow(r).values = [
      'Total',
      sum('B', summary.products), sum('C', summary.units), sum('D', summary.value),
      sum('E', summary.soldOut), sum('F', summary.critical),
    ];
    styleTotalRow(ws, r, 1, 6);
    ws.getCell(r, 2).numFmt = INTEGER;
    ws.getCell(r, 3).numFmt = INTEGER;
    ws.getCell(r, 4).numFmt = MONEY;
    r += 3;
  };

  addGroupTable('Por categoría', 'Categoría', summary.byCategory);
  addGroupTable('Por proveedor', 'Proveedor', summary.byProvider);

  ws.getCell(r, 1).value = `El valor del inventario se calcula a precio de lista (stock × precio). "Crítico" = entre 1 y ${LOW_STOCK_THRESHOLD} unidades.`;
  ws.getCell(r, 1).font = font({ size: 9, italic: true, color: { argb: COLORS.muted } });
  ws.mergeCells(r, 1, r, 6);
};

interface InventoryColumn {
  header: string;
  width: number;
  value: (p: Product) => string | number | null;
  numFmt?: string;
  align?: 'left' | 'center' | 'right';
}

const addProductsSheet = (
  wb: Workbook,
  name: string,
  title: string,
  subtitle: string,
  products: Product[],
  rates: DiscountRates,
  tabColor: string,
) => {
  const columns: InventoryColumn[] = [
    { header: 'Código', width: 12, value: p => p.code || '', align: 'center' },
    { header: 'Producto', width: 40, value: p => p.name },
    { header: 'Categoría', width: 17, value: categoryOf },
    { header: 'Proveedor', width: 24, value: providerOf },
    { header: 'Precio lista', width: 16, value: p => p.price || 0, numFmt: MONEY },
    { header: 'Precio efectivo', width: 19, value: p => getUnitPrice(p, 'efectivo', true, rates), numFmt: MONEY },
    { header: 'Precio transferencia', width: 23, value: p => getUnitPrice(p, 'transferencia', true, rates), numFmt: MONEY },
    { header: 'Stock', width: 11, value: p => p.stock || 0, numFmt: INTEGER, align: 'center' },
    { header: 'Estado stock', width: 17, value: () => null, align: 'center' },
    { header: 'Valor stock', width: 17, value: () => null, numFmt: MONEY },
    { header: 'En tienda', width: 14, value: p => (p.isVisible ? 'Visible' : 'Oculto'), align: 'center' },
    { header: 'Best seller', width: 15, value: p => (p.isFeatured ? '★' : ''), align: 'center' },
  ];
  const width = columns.length;
  const col = (header: string) => columns.findIndex(c => c.header === header) + 1;
  const priceCol = colLetter(col('Precio lista'));
  const stockCol = colLetter(col('Stock'));

  const ws = wb.addWorksheet(name, {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 4, showGridLines: false }],
    properties: { tabColor: { argb: tabColor } },
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4' },
  });
  ws.columns = columns.map(c => ({ width: c.width }));
  addTitle(ws, width, title, subtitle);
  ws.getRow(3).height = 6;

  const headerRow = 4;
  ws.getRow(headerRow).values = columns.map(c => c.header);
  styleHeaderRow(ws, headerRow, 1, width);

  products.forEach((p, i) => {
    const r = headerRow + 1 + i;
    const zebra = i % 2 === 1;
    columns.forEach((c, ci) => {
      const cell = styleBodyCell(ws, r, ci + 1, zebra);
      const v = c.value(p);
      if (v !== null) cell.value = v;
      if (c.numFmt) cell.numFmt = c.numFmt;
      if (c.align) cell.alignment = { vertical: 'middle', horizontal: c.align };
    });
    const valueCell = ws.getCell(r, col('Valor stock'));
    valueCell.value = { formula: `MAX(0,${stockCol}${r})*${priceCol}${r}`, result: stockOf(p) * (p.price || 0) };
    ws.getCell(r, col('Producto')).font = font({ bold: true });
    styleStatusCell(ws, r, col('Estado stock'), getStockStatus(p.stock || 0));
    const visCell = ws.getCell(r, col('En tienda'));
    visCell.font = font({ color: { argb: p.isVisible ? COLORS.greenText : COLORS.slateText } });
    if (!p.isVisible) visCell.fill = solid(COLORS.slateBg);
    if (p.isFeatured) ws.getCell(r, col('Best seller')).font = font({ bold: true, size: 13, color: { argb: COLORS.accent } });
  });

  const lastRow = headerRow + products.length;
  if (products.length) {
    ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: lastRow, column: width } };
    const totalRow = lastRow + 1;
    const row = ws.getRow(totalRow);
    row.getCell(1).value = 'TOTAL';
    row.getCell(2).value = `${products.length} productos`;
    row.getCell(col('Stock')).value = {
      formula: `SUMPRODUCT((${stockCol}${headerRow + 1}:${stockCol}${lastRow}>0)*${stockCol}${headerRow + 1}:${stockCol}${lastRow})`,
      result: products.reduce((s, p) => s + stockOf(p), 0),
    };
    const valueLetter = colLetter(col('Valor stock'));
    row.getCell(col('Valor stock')).value = {
      formula: `SUM(${valueLetter}${headerRow + 1}:${valueLetter}${lastRow})`,
      result: products.reduce((s, p) => s + stockOf(p) * (p.price || 0), 0),
    };
    styleTotalRow(ws, totalRow, 1, width);
    row.getCell(col('Stock')).numFmt = INTEGER;
    row.getCell(col('Stock')).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(col('Valor stock')).numFmt = MONEY;
  } else {
    ws.mergeCells(headerRow + 1, 1, headerRow + 1, width);
    const empty = ws.getCell(headerRow + 1, 1);
    empty.value = 'No hay productos para mostrar.';
    empty.font = font({ italic: true, color: { argb: COLORS.muted } });
    empty.alignment = { horizontal: 'center' };
  }
};

// ---------------------------------------------------------------------------
// API pública
// ---------------------------------------------------------------------------

export interface BuildStockWorkbookOptions {
  products: Product[];
  rates: DiscountRates;
  filters?: StockExportFilters;
  now?: Date;
}

/** Arma el libro: Resumen + Inventario (en el orden de la grilla) + Para reponer (agotados y críticos). */
export const buildStockWorkbook = async ({ products, rates, filters = {}, now = new Date() }: BuildStockWorkbookOptions) => {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'El Terruño · Panel de administración';
  wb.created = now;

  const stamp = now.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const subtitle = `Generado el ${stamp}`;
  const summary = summarizeStock(products);

  addSummarySheet(wb, summary, subtitle, filters);
  addProductsSheet(wb, 'Inventario', 'Inventario completo', `${subtitle} · ${products.length} productos`, products, rates, COLORS.brown);

  const toRestock = products
    .filter(p => getStockStatus(p.stock || 0) !== 'OK')
    .sort((a, b) => (a.stock || 0) - (b.stock || 0) || a.name.localeCompare(b.name));
  addProductsSheet(
    wb, 'Para reponer', 'Productos para reponer',
    `${subtitle} · ${summary.soldOut} agotados y ${summary.critical} críticos, de menor a mayor stock`,
    toRestock, rates, COLORS.redText,
  );

  return wb;
};

export const stockExportFileName = (now = new Date()) => `inventario-el-terruno-${toLocalDateString(now)}.xlsx`;

/** Genera el .xlsx y lo descarga en el navegador. */
export const downloadStockExcel = async (options: BuildStockWorkbookOptions) => {
  const now = options.now ?? new Date();
  const wb = await buildStockWorkbook({ ...options, now });
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = stockExportFileName(now);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
