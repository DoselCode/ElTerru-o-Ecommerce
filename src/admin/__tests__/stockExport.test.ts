import { describe, it, expect } from 'vitest';
import type { Product } from '../../types/product';
import { DEFAULT_DISCOUNT_RATES } from '../utils/posUtils';
import { buildStockWorkbook, getStockStatus, stockExportFileName, summarizeStock } from '../utils/stockExport';

const product = (over: Partial<Product>): Product => ({
  id: over.name || 'x',
  code: '001',
  name: 'Producto',
  category: 'Vinos',
  price: 1000,
  image: '',
  description: '',
  stock: 10,
  isVisible: true,
  ...over,
});

const products: Product[] = [
  product({ id: '1', code: '001', name: 'Malbec', categories: { name: 'Vinos' }, providers: { name: 'Bodega A' }, price: 10000, stock: 12 }),
  product({ id: '2', code: '002', name: 'Salame', categories: { name: 'Fiambres' }, providers: { name: 'Granja B' }, price: 5000, stock: 3 }),
  product({ id: '3', code: '003', name: 'Torrontés', categories: { name: 'Vinos' }, providers: { name: 'Bodega A' }, price: 8000, stock: 0, isVisible: false }),
  product({ id: '4', code: '004', name: 'Aceite', categories: undefined, category: '', providers: undefined, price: 2000, stock: -2 }),
];

describe('getStockStatus', () => {
  it('clasifica agotado, crítico y ok', () => {
    expect(getStockStatus(0)).toBe('Agotado');
    expect(getStockStatus(-1)).toBe('Agotado');
    expect(getStockStatus(1)).toBe('Crítico');
    expect(getStockStatus(5)).toBe('Crítico');
    expect(getStockStatus(6)).toBe('OK');
  });
});

describe('summarizeStock', () => {
  it('calcula totales a precio de lista ignorando stock negativo', () => {
    const s = summarizeStock(products);
    expect(s.products).toBe(4);
    expect(s.units).toBe(15);
    expect(s.value).toBe(12 * 10000 + 3 * 5000);
    expect(s.soldOut).toBe(2);
    expect(s.critical).toBe(1);
    expect(s.ok).toBe(1);
    expect(s.visible).toBe(3);
    expect(s.hidden).toBe(1);
  });

  it('agrupa por categoría y proveedor, con "Sin ..." para los vacíos', () => {
    const s = summarizeStock(products);
    expect(s.byCategory.map(g => g.name)).toEqual(['Vinos', 'Fiambres', 'Sin categoría']);
    expect(s.byCategory[0]).toMatchObject({ products: 2, units: 12, value: 120000, soldOut: 1, critical: 0 });
    expect(s.byProvider.map(g => g.name)).toContain('Sin proveedor');
  });
});

describe('buildStockWorkbook', () => {
  it('arma Resumen, Inventario y Para reponer con los datos esperados', async () => {
    const wb = await buildStockWorkbook({ products, rates: DEFAULT_DISCOUNT_RATES, now: new Date(2026, 11, 1, 10, 30) });
    expect(wb.worksheets.map(ws => ws.name)).toEqual(['Resumen', 'Inventario', 'Para reponer']);

    const inv = wb.getWorksheet('Inventario')!;
    expect(inv.getRow(4).getCell(2).value).toBe('Producto');
    expect(inv.getRow(5).getCell(2).value).toBe('Malbec');
    expect(inv.getRow(5).getCell(6).value).toBe(9000); // efectivo con 10% por defecto
    expect(inv.getRow(5).getCell(9).value).toBe('✔ OK');
    expect(inv.getRow(6).getCell(9).value).toBe('⚠ Crítico');
    expect(inv.getRow(7).getCell(9).value).toBe('⛔ Agotado');
    expect(inv.getRow(9).getCell(1).value).toBe('TOTAL');

    const restock = wb.getWorksheet('Para reponer')!;
    const names = [5, 6, 7].map(r => restock.getRow(r).getCell(2).value);
    expect(names).toEqual(['Aceite', 'Torrontés', 'Salame']);

    const buffer = await wb.xlsx.writeBuffer();
    expect(buffer.byteLength).toBeGreaterThan(5000);
  });

  it('no falla con un inventario vacío', async () => {
    const wb = await buildStockWorkbook({ products: [], rates: DEFAULT_DISCOUNT_RATES });
    expect(wb.getWorksheet('Inventario')!.getRow(5).getCell(1).value).toBe('No hay productos para mostrar.');
    await expect(wb.xlsx.writeBuffer()).resolves.toBeDefined();
  });
});

describe('stockExportFileName', () => {
  it('incluye la fecha local', () => {
    expect(stockExportFileName(new Date(2026, 11, 1))).toBe('inventario-el-terruno-2026-12-01.xlsx');
  });
});
