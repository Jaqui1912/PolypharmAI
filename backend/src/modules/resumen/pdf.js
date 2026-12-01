import PDFDocument from 'pdfkit';
import { AVISO } from '../conciliacion/motor.js';

/*
 * Resumen de una página para el médico (RF-13).
 * Recibe datos ya consultados y devuelve un Buffer con el PDF.
 */
const fecha = (d) => new Date(d).toLocaleDateString('es-MX', { day: '2-digit', month: 'long', year: 'numeric' });

export function generarResumenPdf({ nombre, condiciones, base, temporales, fechaGeneracion = new Date() }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 50, info: { Title: 'Resumen de medicamentos' } });
    const partes = [];
    doc.on('data', (p) => partes.push(p));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);

    doc.font('Helvetica-Bold').fontSize(16).text('Resumen de medicamentos para la consulta');
    doc.font('Helvetica').fontSize(10).fillColor('#555')
      .text(`Paciente: ${nombre ?? 'Sin nombre'}    Generado: ${fecha(fechaGeneracion)}    Fuente: PolyPharmAI`);
    doc.moveDown(0.6).fillColor('#000');

    doc.font('Helvetica-Bold').fontSize(11).text('Condiciones declaradas por el paciente');
    doc.font('Helvetica').fontSize(10).text(condiciones?.length ? condiciones.join(', ') : 'No declaró condiciones.');
    doc.moveDown(0.6);

    const seccion = (titulo, lista) => {
      doc.font('Helvetica-Bold').fontSize(11).text(titulo);
      if (!lista.length) { doc.font('Helvetica').fontSize(10).text('Ninguno registrado.'); doc.moveDown(0.6); return; }
      for (const m of lista) {
        const generico = m.denominacion_generica ?? m.nombre_leido;
        const linea1 = [generico, m.concentracion, m.forma_farmaceutica].filter(Boolean).join(' · ');
        const linea2 = [m.dosis, m.frecuencia, m.duracion].filter(Boolean).join(', ');
        const restante = m.cantidad_restante ?? m.inventario?.cantidad_restante;
        const inicial = m.cantidad_inicial ?? m.inventario?.cantidad_inicial ?? restante;
        const unidad = m.unidad_inventario ?? m.inventario?.unidad_inventario ?? 'unidades';
        const dias = m.dias_estimados ?? m.inventario?.dias_restantes;
        const invTexto = restante !== null && restante !== undefined
          ? `    Inventario: ${restante}/${inicial} ${unidad}${dias !== null && dias !== undefined ? ` (~${dias} días)` : ''}`
          : '';
        doc.font('Helvetica-Bold').fontSize(10).text(`• ${linea1}`, { continued: !m.verificado });
        if (!m.verificado) doc.font('Helvetica-Oblique').fillColor('#B00020').text('  (No verificado)').fillColor('#000');
        doc.font('Helvetica').fontSize(9).fillColor('#333')
          .text(`   Como aparece en la receta: ${m.nombre_leido}${linea2 ? `    Indicación: ${linea2}` : ''}` +
            `${invTexto}${m.fecha_fin ? `    Hasta: ${fecha(m.fecha_fin)}` : ''}`)
          .fillColor('#000');
      }
      doc.moveDown(0.6);
    };
    seccion(`Tratamiento base (${base.length})`, base);
    seccion(`Recetas temporales activas (${temporales.length})`, temporales);

    doc.moveDown(0.4).font('Helvetica-Oblique').fontSize(8).fillColor('#555').text(
      `${AVISO} Los datos fueron capturados por el paciente a partir de sus recetas y revisados por él mismo. ` +
      '"No verificado" significa que el medicamento no coincidió con el catálogo de la app.',
    );
    doc.end();
  });
}
