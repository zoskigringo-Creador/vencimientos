'use strict';
/* ===== ANÁLISIS + EXPORTACIÓN (PDF y Excel) ===== */

const huellaFmt = h => String(h || '').slice(0, 16).toUpperCase().replace(/(.{4})(?=.)/g, '$1-');
const dateObj = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };

/* ---------- análisis: deduplicar, riesgo y alertas automáticas ---------- */
// rows = reporte_items + { rep: reporte }
function unirItems(reps, items) {
  const by = new Map(reps.map(r => [r.id, r]));
  return items.map(i => ({ ...i, rep: by.get(i.reporte_id) })).filter(i => i.rep);
}
// Si un usuario envió varias veces en el mismo mes, se queda con el último envío de cada lote.
function ultimoPorPeriodo(rows) {
  const m = new Map();
  for (const r of rows) {
    const k = [r.rep.periodo, r.rep.user_id, r.cod_merca, r.vencimiento, r.unidad].join('|');
    const p = m.get(k);
    if (!p || r.rep.enviado_at > p.rep.enviado_at) m.set(k, r);
  }
  return [...m.values()];
}
function detectarAlertas(rows) {
  const vig = ultimoPorPeriodo(rows);
  const out = [];
  const periodos = [...new Set(vig.map(r => r.rep.periodo))].sort();
  const ultimo = periodos[periodos.length - 1];
  // 1) vencidos / críticos del último período
  for (const r of vig.filter(r => r.rep.periodo === ultimo)) {
    const d = daysTo(r.vencimiento), n = nivel(d);
    if (n === 'Vencido') out.push({ tipo: 'Vencido', sev: 1, r, detalle: `Venció hace ${-d} días · ${nf(r.cantidad)} ${r.unidad}` });
    else if (n === 'Crítico') out.push({ tipo: 'Crítico (≤30 d)', sev: 2, r, detalle: `Vence en ${d} días · ${nf(r.cantidad)} ${r.unidad}` });
  }
  // 2) sin rotación: mismo lote (producto + vencimiento + unidad) en 2+ períodos y la cantidad NO bajó
  const lotes = new Map();
  for (const r of vig) {
    const k = [r.cod_merca, r.vencimiento, r.unidad, r.rep.user_id].join('|');
    (lotes.get(k) || lotes.set(k, []).get(k)).push(r);
  }
  for (const L of lotes.values()) {
    if (L.length < 2) continue;
    L.sort((a, b) => a.rep.periodo.localeCompare(b.rep.periodo));
    const a = L[0], b = L[L.length - 1];
    if (b.rep.periodo !== ultimo) continue;
    if (Number(b.cantidad) >= Number(a.cantidad))
      out.push({ tipo: 'Sin rotación', sev: 3, r: b, detalle: `Mismo lote en ${L.length} meses (${periodoLabel(a.rep.periodo)} → ${periodoLabel(b.rep.periodo)}): ${nf(a.cantidad)} → ${nf(b.cantidad)} ${b.unidad}, no bajó` });
  }
  // 3) reincidentes: el producto aparece en 3+ períodos distintos
  const prod = new Map();
  for (const r of vig) (prod.get(r.cod_merca) || prod.set(r.cod_merca, new Map()).get(r.cod_merca)).set(r.rep.periodo, r);
  for (const [, pm] of prod) {
    if (pm.size >= 3 && pm.has(ultimo)) {
      const r = pm.get(ultimo);
      out.push({ tipo: 'Reincidente', sev: 4, r, detalle: `Reportado en ${pm.size} meses distintos (baja rotación sostenida)` });
    }
  }
  return out.sort((a, b) => a.sev - b.sev || daysTo(a.r.vencimiento) - daysTo(b.r.vencimiento));
}
function resumenPorPeriodo(rows) {
  const vig = ultimoPorPeriodo(rows);
  const m = new Map();
  for (const r of vig) {
    const p = r.rep.periodo;
    const o = m.get(p) || { periodo: p, reportes: new Set(), items: 0, Vencido: 0, Crítico: 0, Alto: 0, Medio: 0, Bajo: 0 };
    o.reportes.add(r.rep.id); o.items++;
    // el riesgo se mide con la fecha de vencimiento respecto al último día del período reportado
    const [y, mm] = p.split('-').map(Number);
    const fin = new Date(Date.UTC(y, mm, 0)).toISOString().slice(0, 10);
    o[nivel(dayNum(r.vencimiento) - dayNum(fin))]++;
    m.set(p, o);
  }
  return [...m.values()].sort((a, b) => a.periodo.localeCompare(b.periodo)).map(o => ({ ...o, reportes: o.reportes.size }));
}

/* ====================================================================
   PDF  (A4 horizontal, con firma y código de verificación)
   ==================================================================== */
function crearPDF(rep, items) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const teal = [15, 118, 110];

  doc.setFillColor(...teal); doc.rect(0, 0, W, 24, 'F');
  doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(16);
  doc.text('Reporte de productos con baja rotación', 12, 11);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
  doc.text(`${CFG.EMPRESA}  ·  Control de vencimientos`, 12, 18);
  doc.setFontSize(9); doc.text(`Período: ${periodoLabel(rep.periodo)}`, W - 12, 11, { align: 'right' });
  doc.text(`ID: ${rep.id.slice(0, 8).toUpperCase()}`, W - 12, 18, { align: 'right' });

  doc.setTextColor(40); doc.setFontSize(10);
  const info = [['Responsable', rep.full_name], ['Usuario', rep.username], ['Encargado (base)', rep.encargado || '-'],
    ['Enviado', fmtDT(rep.enviado_at)], ['Total de ítems', String(items.length)]];
  let x = 12;
  info.forEach(([k, v], i) => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(110); doc.text(k.toUpperCase(), x, 32);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(30); doc.text(String(v), x, 37.5);
    x += [58, 40, 62, 48, 30][i];
  });

  const ord = [...items].sort((a, b) => a.vencimiento.localeCompare(b.vencimiento) || a.xdesc.localeCompare(b.xdesc));
  const colR = { 'Vencido': [254, 202, 202], 'Crítico': [254, 226, 226], 'Alto': [255, 237, 213], 'Medio': [254, 249, 195], 'Bajo': [220, 252, 231] };
  doc.autoTable({
    startY: 42,
    head: [['#', 'Cód. barra', 'Cód. caja', 'Descripción', 'Proveedor', 'Vencimiento', 'Riesgo', 'Cantidad', 'Unidad', 'Observación']],
    body: ord.map((i, n) => [n + 1, i.cod_barra || '', i.cod_merca, i.xdesc, i.proveedor || '', fmtDate(i.vencimiento), nivel(daysTo(i.vencimiento)), nf(i.cantidad), i.unidad, i.nota || '']),
    styles: { fontSize: 8, cellPadding: 1.6, valign: 'middle', lineColor: [225, 231, 230], lineWidth: .1 },
    headStyles: { fillColor: teal, textColor: 255, fontStyle: 'bold', halign: 'center' },
    alternateRowStyles: { fillColor: [247, 250, 249] },
    columnStyles: { 0: { cellWidth: 8, halign: 'center' }, 1: { cellWidth: 29 }, 2: { cellWidth: 22 }, 3: { cellWidth: 70 }, 4: { cellWidth: 36 }, 5: { cellWidth: 22, halign: 'center' }, 6: { cellWidth: 17, halign: 'center' }, 7: { cellWidth: 16, halign: 'right' }, 8: { cellWidth: 16, halign: 'center' } },
    didParseCell: d => { if (d.section === 'body' && d.column.index === 6) { d.cell.styles.fillColor = colR[d.cell.raw] || d.cell.styles.fillColor; d.cell.styles.fontStyle = 'bold'; } },
    margin: { left: 12, right: 12, bottom: 16 }
  });

  let y = doc.lastAutoTable.finalY + 8;
  if (y > H - 62) { doc.addPage(); y = 20; }
  doc.setDrawColor(200); doc.setLineWidth(.2); doc.roundedRect(12, y, 120, 44, 2, 2);
  doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(110); doc.text('FIRMA Y ACLARACIÓN DEL RESPONSABLE', 16, y + 6);
  try { doc.addImage(rep.firma, 'PNG', 18, y + 8, 60, 20); } catch (e) { /* firma no legible */ }
  doc.setDrawColor(90); doc.line(16, y + 30, 90, y + 30);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(30);
  doc.text(rep.aclaracion || rep.full_name, 16, y + 35);
  doc.setFontSize(8); doc.setTextColor(100); doc.text(`Firmado digitalmente el ${fmtDT(rep.enviado_at)}`, 16, y + 40);

  doc.roundedRect(138, y, W - 150, 44, 2, 2);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.text('CÓDIGO DE VERIFICACIÓN', 142, y + 6);
  doc.setFont('courier', 'bold'); doc.setFontSize(11); doc.setTextColor(15, 118, 110); doc.text(huellaFmt(rep.huella), 142, y + 14);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(100);
  doc.text(doc.splitTextToSize('Este código identifica de forma única los datos enviados. Si cambia cualquier producto, fecha o cantidad, el código deja de coincidir con el registro del sistema.', W - 160), 142, y + 21);

  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) {
    doc.setPage(p); doc.setFontSize(8); doc.setTextColor(130); doc.setFont('helvetica', 'normal');
    doc.text(`${CFG.EMPRESA} · ${rep.full_name} · ${periodoLabel(rep.periodo)}`, 12, H - 7);
    doc.text(`Página ${p} de ${n}`, W - 12, H - 7, { align: 'right' });
  }
  return doc;
}
const nombrePDF = rep => `Vencimientos_${safeName(rep.full_name)}_${rep.periodo}_${rep.id.slice(0, 6)}.pdf`;
const descargarPDF = (rep, items) => descargar(crearPDF(rep, items).output('blob'), nombrePDF(rep));

/* ====================================================================
   EXCEL
   ==================================================================== */
const XL = { pri: 'FF0F766E', priD: 'FF115E59', priL: 'FFCCFBF1', gris: 'FFF3F6F5', borde: 'FFD1D9D7', blanco: 'FFFFFFFF' };
const xlBorde = { top: { style: 'thin', color: { argb: XL.borde } }, left: { style: 'thin', color: { argb: XL.borde } }, bottom: { style: 'thin', color: { argb: XL.borde } }, right: { style: 'thin', color: { argb: XL.borde } } };
const FMT = { date: 'dd/mm/yyyy', dt: 'dd/mm/yyyy hh:mm', num: '#,##0.##', int: '#,##0', txt: '@' };

function xlTitulo(ws, ncols, titulo, sub) {
  ws.mergeCells(1, 1, 1, Math.max(2, ncols));
  const c = ws.getCell(1, 1); c.value = titulo;
  c.font = { name: 'Calibri', size: 16, bold: true, color: { argb: XL.blanco } };
  c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.pri } };
  c.alignment = { vertical: 'middle', indent: 1 }; ws.getRow(1).height = 30;
  ws.mergeCells(2, 1, 2, Math.max(2, ncols));
  const s = ws.getCell(2, 1); s.value = sub || '';
  s.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF4B5563' } };
  s.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.priL } };
  s.alignment = { vertical: 'middle', indent: 1 }; ws.getRow(2).height = 20;
}
// Hoja con tabla: fila 1 título, 2 subtítulo, 4 encabezado, 5+ datos
function xlTabla(wb, name, { titulo, sub, cols, rows, tab, totales }) {
  const ws = wb.addWorksheet(name, { properties: { tabColor: { argb: tab || XL.pri } }, views: [{ state: 'frozen', ySplit: 4, showGridLines: false }] });
  ws.columns = cols.map(c => ({ width: c.w || 14 }));
  xlTitulo(ws, cols.length, titulo, sub);
  const hr = ws.getRow(4); hr.height = 32;
  cols.forEach((c, i) => {
    const cell = hr.getCell(i + 1); cell.value = c.h;
    cell.font = { name: 'Calibri', bold: true, size: 11, color: { argb: XL.blanco } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.priD } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }; cell.border = xlBorde;
  });
  rows.forEach((r, ri) => {
    const row = ws.getRow(5 + ri);
    cols.forEach((c, i) => {
      const cell = row.getCell(i + 1); let v = r[c.k];
      if (c.t === 'date' && v) v = dateObj(v); else if (c.t === 'dt' && v) v = new Date(v);
      cell.value = v ?? null;
      if (FMT[c.t]) cell.numFmt = FMT[c.t];
      cell.font = { name: 'Calibri', size: 10 };
      cell.alignment = { vertical: 'top', wrapText: !!c.wrap, horizontal: c.a || (['num', 'int'].includes(c.t) ? 'right' : ['date', 'dt'].includes(c.t) ? 'center' : 'left') };
      cell.border = xlBorde;
      if (ri % 2) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7FAF9' } };
    });
  });
  const last = 4 + rows.length;
  if (totales && rows.length) {
    const tr = ws.getRow(last + 1);
    cols.forEach((c, i) => {
      const cell = tr.getCell(i + 1);
      if (i === 0) cell.value = 'TOTAL';
      if (totales.includes(c.k)) { const L = ws.getColumn(i + 1).letter; cell.value = { formula: `SUBTOTAL(109,${L}5:${L}${last})`, result: rows.reduce((s, r) => s + (Number(r[c.k]) || 0), 0) }; cell.numFmt = FMT[c.t] || FMT.num; }
      cell.font = { bold: true, name: 'Calibri' }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.priL } }; cell.border = xlBorde;
    });
  }
  if (rows.length) ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: last, column: cols.length } };
  ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4', margins: { left: .4, right: .4, top: .6, bottom: .6, header: .3, footer: .3 } };
  ws.headerFooter = { oddFooter: `&L${CFG.EMPRESA} · Auditoría de vencimientos&RPágina &P de &N` };
  return { ws, first: 5, last };
}
function xlColorRiesgo(ws, ref) {
  const mk = (t, bg, fg) => ({ type: 'containsText', operator: 'containsText', text: t, style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: bg } }, font: { bold: true, color: { argb: fg } } } });
  ws.addConditionalFormatting({ ref, rules: [
    { ...mk('Vencido', 'FFFECACA', 'FF7F1D1D'), priority: 1 }, { ...mk('Crítico', 'FFFEE2E2', 'FFB91C1C'), priority: 2 },
    { ...mk('Alto', 'FFFFEDD5', 'FFC2410C'), priority: 3 }, { ...mk('Medio', 'FFFEF9C3', 'FF854D0E'), priority: 4 },
    { ...mk('Bajo', 'FFDCFCE7', 'FF166534'), priority: 5 }] });
}
const F_RIESGO = r => `IF(${r}<0,"Vencido",IF(${r}<=30,"Crítico",IF(${r}<=60,"Alto",IF(${r}<=90,"Medio","Bajo"))))`;

function colsDetalle(conRep) {
  const c = [];
  if (conRep) c.push({ h: 'Período', k: 'periodo', w: 11, a: 'center' }, { h: 'Enviado', k: 'enviado', w: 17, t: 'dt' }, { h: 'Usuario', k: 'usuario', w: 22 }, { h: 'Encargado', k: 'encargado', w: 20 });
  c.push({ h: 'Cód. barra', k: 'cod_barra', w: 17, t: 'txt' }, { h: 'Cód. caja', k: 'cod_merca', w: 12 }, { h: 'Descripción', k: 'xdesc', w: 44, wrap: true },
    { h: 'Proveedor', k: 'proveedor', w: 22 }, { h: 'Vencimiento', k: 'vencimiento', w: 13, t: 'date' },
    { h: 'Días p/ vencer', k: 'dias', w: 11, t: 'int' }, { h: 'Riesgo', k: 'riesgo', w: 11, a: 'center' },
    { h: 'Cantidad', k: 'cantidad', w: 11, t: 'num' }, { h: 'Unidad', k: 'unidad', w: 10, a: 'center' }, { h: 'Observación', k: 'nota', w: 28, wrap: true });
  if (conRep) c.push({ h: 'ID reporte', k: 'rid', w: 11 }, { h: 'Verificación', k: 'huella', w: 22 });
  return c;
}
function filasDetalle(items, conRep, repOf) {
  return items.map(i => {
    const rep = repOf ? repOf(i) : null, d = daysTo(i.vencimiento);
    const o = { cod_barra: i.cod_barra, cod_merca: i.cod_merca, xdesc: i.xdesc, proveedor: i.proveedor, vencimiento: i.vencimiento, cantidad: Number(i.cantidad), unidad: i.unidad, nota: i.nota, dias: d, riesgo: nivel(d) };
    if (conRep && rep) Object.assign(o, { periodo: rep.periodo, enviado: rep.enviado_at, usuario: rep.full_name, encargado: rep.encargado, rid: rep.id.slice(0, 8).toUpperCase(), huella: huellaFmt(rep.huella) });
    return o;
  });
}
// Convierte "días" y "riesgo" en fórmulas vivas (se recalculan al abrir el Excel)
function xlFormulasRiesgo(ws, cols, rows, first) {
  const iV = cols.findIndex(c => c.k === 'vencimiento') + 1, iD = cols.findIndex(c => c.k === 'dias') + 1, iR = cols.findIndex(c => c.k === 'riesgo') + 1;
  const L = n => ws.getColumn(n).letter;
  rows.forEach((r, k) => {
    const rn = first + k;
    ws.getCell(rn, iD).value = { formula: `${L(iV)}${rn}-TODAY()`, result: r.dias };
    ws.getCell(rn, iR).value = { formula: F_RIESGO(`${L(iD)}${rn}`), result: r.riesgo };
  });
  if (rows.length) xlColorRiesgo(ws, `${L(iR)}${first}:${L(iR)}${first + rows.length - 1}`);
}

async function crearExcelReporte(rep, items) {
  const wb = new ExcelJS.Workbook();
  wb.creator = CFG.EMPRESA; wb.created = new Date();
  const cols = colsDetalle(false);
  const ord = [...items].sort((a, b) => a.vencimiento.localeCompare(b.vencimiento));
  const rows = filasDetalle(ord, false);
  const { ws, first } = xlTabla(wb, 'Reporte', { titulo: `Reporte de baja rotación · ${rep.full_name} · ${periodoLabel(rep.periodo)}`, sub: `${CFG.EMPRESA}  |  Enviado: ${fmtDT(rep.enviado_at)}  |  Usuario: ${rep.username}  |  Verificación: ${huellaFmt(rep.huella)}`, cols, rows, totales: ['cantidad'] });
  xlFormulasRiesgo(ws, cols, rows, first);
  try {
    const img = wb.addImage({ base64: rep.firma, extension: 'png' });
    const fr = first + rows.length + 3;
    ws.getCell(fr, 1).value = 'Firma y aclaración del responsable'; ws.getCell(fr, 1).font = { bold: true };
    ws.addImage(img, { tl: { col: 0, row: fr }, ext: { width: 260, height: 90 } });
    ws.getCell(fr + 6, 1).value = rep.aclaracion || rep.full_name;
  } catch (e) { /* sin firma */ }
  return wb.xlsx.writeBuffer();
}
const nombreXLSX = rep => `Vencimientos_${safeName(rep.full_name)}_${rep.periodo}_${rep.id.slice(0, 6)}.xlsx`;
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
async function descargarExcelReporte(rep, items) { descargar(new Blob([await crearExcelReporte(rep, items)], { type: XLSX_MIME }), nombreXLSX(rep)); }

/* ---------- Excel de AUDITORÍA (Owner) ---------- */
async function crearExcelAuditoria({ reps, items, stats, logs, titulo }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = CFG.EMPRESA; wb.created = new Date();
  const rows = unirItems(reps, items);
  const vig = ultimoPorPeriodo(rows);
  const alertas = detectarAlertas(rows);
  const resumen = resumenPorPeriodo(rows);

  // --- Portada ---
  const p = wb.addWorksheet('Portada', { properties: { tabColor: { argb: XL.priD } }, views: [{ showGridLines: false }] });
  p.columns = [{ width: 4 }, { width: 34 }, { width: 24 }, { width: 60 }];
  p.mergeCells('B2:D2'); p.getCell('B2').value = 'AUDITORÍA DE PRODUCTOS DE BAJA ROTACIÓN';
  p.getCell('B2').font = { size: 20, bold: true, color: { argb: XL.blanco } }; p.getCell('B2').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.pri } };
  p.getRow(2).height = 42; p.getCell('B2').alignment = { vertical: 'middle', indent: 1 };
  p.mergeCells('B3:D3'); p.getCell('B3').value = `${CFG.EMPRESA}  ·  ${titulo}`; p.getCell('B3').font = { size: 12, italic: true }; p.getRow(3).height = 24; p.getCell('B3').alignment = { indent: 1 };
  const nUsers = new Set(reps.map(r => r.user_id)).size;
  const kp = [
    ['Fecha de emisión', fmtDT(new Date().toISOString()), 'Generado desde el panel del Owner.'],
    ['Reportes incluidos', reps.length, 'Cada reporte está firmado por el responsable.'],
    ['Usuarios que reportaron', nUsers, ''],
    ['Líneas de producto (lotes)', vig.length, 'Si un usuario envió dos veces en el mes, cuenta el último envío.'],
    ['Vencidos', vig.filter(r => daysTo(r.vencimiento) < 0).length, 'A la fecha de emisión.'],
    ['Críticos (≤ 30 días)', vig.filter(r => { const d = daysTo(r.vencimiento); return d >= 0 && d <= 30; }).length, ''],
    ['Alertas automáticas', alertas.length, 'Ver hoja “Alertas”.']];
  kp.forEach(([a, b, c], i) => {
    const r = 5 + i; p.getCell(r, 2).value = a; p.getCell(r, 3).value = b; p.getCell(r, 4).value = c;
    p.getCell(r, 2).font = { bold: true }; p.getCell(r, 3).font = { bold: true, size: 13, color: { argb: XL.priD } }; p.getCell(r, 3).alignment = { horizontal: 'left' };
    p.getCell(r, 4).font = { italic: true, color: { argb: 'FF6B7280' } };
    for (let c2 = 2; c2 <= 4; c2++) p.getCell(r, c2).border = { bottom: { style: 'hair', color: { argb: XL.borde } } };
  });
  p.getCell('B14').value = 'Cómo verificar'; p.getCell('B14').font = { bold: true, size: 12, color: { argb: XL.priD } };
  ['• Cada reporte lleva un “Código de verificación” (huella SHA-256) calculado por el servidor.',
   '• Si se altera un producto, fecha o cantidad, el código ya no coincide con el registro del sistema.',
   '• Las columnas “Días p/ vencer” y “Riesgo” son fórmulas: se recalculan cada vez que se abre el archivo.',
   '• Riesgo: Vencido (<0 d) · Crítico (≤30 d) · Alto (≤60 d) · Medio (≤90 d) · Bajo (>90 d).',
   '• La hoja “Bitácora” registra accesos, intentos fallidos, envíos y cambios de configuración.'].forEach((t, i) => { p.mergeCells(15 + i, 2, 15 + i, 4); p.getCell(15 + i, 2).value = t; p.getCell(15 + i, 2).alignment = { wrapText: true }; });

  // --- Detalle ---
  const cd = colsDetalle(true);
  const fd = filasDetalle(vig.sort((a, b) => b.rep.periodo.localeCompare(a.rep.periodo) || a.rep.full_name.localeCompare(b.rep.full_name) || a.vencimiento.localeCompare(b.vencimiento)), true, i => i.rep);
  const det = xlTabla(wb, 'Detalle', { titulo: 'Detalle de productos reportados', sub: `${titulo} · filtrable por columna`, cols: cd, rows: fd, totales: ['cantidad'] });
  xlFormulasRiesgo(det.ws, cd, fd, det.first);

  // --- Resumen mensual (línea de tiempo) ---
  xlTabla(wb, 'Línea de tiempo', { titulo: 'Evolución mensual', sub: 'Riesgo medido respecto al último día de cada mes reportado', tab: 'FF14B8A6',
    cols: [{ h: 'Período', k: 'p', w: 14, a: 'center' }, { h: 'Reportes', k: 'reportes', w: 11, t: 'int' }, { h: 'Ítems', k: 'items', w: 11, t: 'int' }, { h: 'Vencido', k: 'Vencido', w: 11, t: 'int' }, { h: 'Crítico', k: 'Crítico', w: 11, t: 'int' }, { h: 'Alto', k: 'Alto', w: 11, t: 'int' }, { h: 'Medio', k: 'Medio', w: 11, t: 'int' }, { h: 'Bajo', k: 'Bajo', w: 11, t: 'int' }],
    rows: resumen.map(o => ({ ...o, p: periodoLabel(o.periodo) })), totales: ['reportes', 'items', 'Vencido', 'Crítico', 'Alto', 'Medio', 'Bajo'] });

  // --- Por usuario ---
  const porU = new Map();
  for (const r of reps) { const o = porU.get(r.user_id) || { usuario: r.full_name, encargado: r.encargado, reportes: 0, items: 0, ultimo: null }; o.reportes++; o.items += r.total_items; if (!o.ultimo || r.enviado_at > o.ultimo) o.ultimo = r.enviado_at; porU.set(r.user_id, o); }
  xlTabla(wb, 'Por usuario', { titulo: 'Actividad por usuario', sub: titulo, tab: 'FF0EA5E9',
    cols: [{ h: 'Usuario', k: 'usuario', w: 28 }, { h: 'Encargado', k: 'encargado', w: 24 }, { h: 'Reportes', k: 'reportes', w: 11, t: 'int' }, { h: 'Ítems enviados', k: 'items', w: 14, t: 'int' }, { h: 'Último envío', k: 'ultimo', w: 18, t: 'dt' }],
    rows: [...porU.values()].sort((a, b) => a.usuario.localeCompare(b.usuario)), totales: ['reportes', 'items'] });

  // --- Alertas ---
  xlTabla(wb, 'Alertas', { titulo: 'Detecciones automáticas de riesgo', sub: 'Vencidos, críticos, lotes sin rotación y productos reincidentes (último período)', tab: 'FFDC2626',
    cols: [{ h: 'Tipo', k: 'tipo', w: 18 }, { h: 'Cód. caja', k: 'cod', w: 12 }, { h: 'Descripción', k: 'xdesc', w: 44, wrap: true }, { h: 'Proveedor', k: 'prov', w: 22 }, { h: 'Responsable', k: 'resp', w: 24 }, { h: 'Vencimiento', k: 'venc', w: 13, t: 'date' }, { h: 'Detalle', k: 'detalle', w: 60, wrap: true }],
    rows: alertas.map(a => ({ tipo: a.tipo, cod: a.r.cod_merca, xdesc: a.r.xdesc, prov: a.r.proveedor, resp: a.r.rep.full_name, venc: a.r.vencimiento, detalle: a.detalle })) });

  // --- Accesos ---
  if (stats) xlTabla(wb, 'Accesos', { titulo: 'Uso del sistema por usuario', sub: 'Sesiones, tiempo conectado e intentos de ingreso', tab: 'FF7C3AED',
    cols: [{ h: 'Usuario', k: 'full_name', w: 26 }, { h: 'Login', k: 'username', w: 16 }, { h: 'Rol', k: 'role', w: 9, a: 'center' }, { h: 'Habilitado', k: 'hab', w: 11, a: 'center' }, { h: 'Sesiones', k: 'sesiones', w: 10, t: 'int' }, { h: 'Tiempo total', k: 'tiempo', w: 14, a: 'center' }, { h: 'Último acceso', k: 'ultimo_acceso', w: 18, t: 'dt' }, { h: 'Ingresos OK', k: 'ingresos_ok', w: 11, t: 'int' }, { h: 'Clave fallida', k: 'clave_fallida', w: 11, t: 'int' }, { h: 'Intentos con acceso CERRADO', k: 'intentos_con_acceso_cerrado', w: 16, t: 'int' }, { h: 'Intentos usuario deshabilitado', k: 'intentos_usuario_deshabilitado', w: 16, t: 'int' }, { h: 'Reportes', k: 'reportes', w: 10, t: 'int' }],
    rows: stats.map(u => ({ ...u, hab: u.enabled ? 'Sí' : 'No', tiempo: fmtDur(u.segundos) })) });

  // --- Bitácora ---
  if (logs) xlTabla(wb, 'Bitácora', { titulo: 'Bitácora de eventos', sub: `Últimos ${logs.length} eventos registrados por el sistema`, tab: 'FF6B7280',
    cols: [{ h: 'Fecha y hora', k: 'created_at', w: 19, t: 'dt' }, { h: 'Usuario', k: 'username', w: 18 }, { h: 'Evento', k: 'evento', w: 26 }, { h: 'Detalle', k: 'det', w: 70, wrap: true }, { h: 'Dispositivo', k: 'ua', w: 40, wrap: true }],
    rows: logs.map(l => ({ ...l, det: Object.entries(l.detalle || {}).map(([k, v]) => `${k}: ${v}`).join(' · ') })) });

  return wb.xlsx.writeBuffer();
}
