// node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const L = require('../odoo-logica.js');

test('nombre del almacén sin "SUNL Showroom"', () => {
  assert.strictEqual(L.nombreAlmacen('Aguascalientes - SUNL Showroom'), 'Aguascalientes');
  assert.strictEqual(L.nombreAlmacen('Bodega 1 - SUNL (Granja)'), 'Bodega 1 (Granja)');
});

test('producto: tipo de la categoría y color del paréntesis', () => {
  const p = L.producto({nombre: '[ATV125-CR-VEC] ATV O CUATRIMOTO NUEVA IMPORTADA 125 CC MARCA SUNL DE MEXICO, DOBLE PARRILLA (VERDE CAMU)',
    categoria: 'SUNL / ATV / 125 cc', codigo: 'ATV125-CR-VEC'});
  assert.strictEqual(p.titulo, 'ATV 125 cc');
  assert.strictEqual(p.color, 'Verde Camu');
  assert.strictEqual(p.codigo, 'ATV125-CR-VEC');
});

test('tipo en tipo oración, sin tocar ATV ni UTV', () => {
  assert.strictEqual(L.producto({nombre: 'X', categoria: 'SUNL / CROSS / 125 cc'}).titulo, 'Cross 125 cc');
  assert.strictEqual(L.producto({nombre: 'X', categoria: 'SUNL / ATV / ELÉCTRICA'}).titulo, 'ATV Eléctrica');
  assert.strictEqual(L.producto({nombre: 'X', categoria: 'SUNL / GO KART / 200 cc'}).titulo, 'Go Kart 200 cc');
  assert.strictEqual(L.producto({nombre: 'X', categoria: 'SUNL / UTV / 400 cc'}).titulo, 'UTV 400 cc');
});

test('producto sin subcategoría usa el principio del nombre', () => {
  const p = L.producto({nombre: '[SILLA-E] SILLA ELECTRICA NUEVA IMPORTADA MARCA SUNL', categoria: 'SUNL'});
  assert.strictEqual(p.titulo, 'Silla Electrica');
});

test('pasto: submarca y ancho', () => {
  const p = {nombre: '[P-OA-2M-18MM] PASTO SINTETICO NUEVO IMPORTADO MARCA PASTITO SUBMARCA OASIS 18 MM (2 m)',
    categoria: 'PASTITO / RESIDENCIAL', codigo: 'P-OA-2M-18MM'};
  assert.strictEqual(L.anchoPasto(p), 2);
  assert.strictEqual(L.producto(p).titulo, 'Pasto Oasis 18 mm · 2 m');
  assert.strictEqual(L.anchoPasto({codigo: 'P-CA-4M-25MM'}), 4);
  assert.strictEqual(L.anchoPasto({codigo: 'P-BI-AG-2M', nombre: 'X (2 m)'}), 2);
});

test('rollos: 2 m × 25 m = 50 m²; 4 m = 100 m²', () => {
  assert.strictEqual(L.rollos(434.89, 2), 8.7);
  assert.strictEqual(L.rollos(100, 4), 1);
  assert.strictEqual(L.rollos(0, 2), null);
  assert.strictEqual(L.rollos(50, null), null);
});

test('serie y pedimento', () => {
  assert.deepStrictEqual(L.serie('ABCDE12345F000001 / 24  16  1234  4000001'), {serie: 'ABCDE12345F000001', pedimento: '24 16 1234 4000001'});
  assert.deepStrictEqual(L.serie('LOTE'), {serie: 'LOTE', pedimento: ''});
});

test('tipo de movimiento visto desde un almacén', () => {
  assert.strictEqual(L.tipoMov({de_uso: 'internal', a_uso: 'customer'}).texto, 'Venta');
  assert.strictEqual(L.tipoMov({de_uso: 'customer', a_uso: 'internal'}).signo, 1);
  assert.strictEqual(L.tipoMov({de_uso: 'internal', a_uso: 'inventory'}).texto, 'Ajuste: se quitó');
  const t = {de_uso: 'internal', a_uso: 'internal', de_almacen: 'S-BD1', a_almacen: 'S-AGS'};
  assert.deepStrictEqual([L.tipoMov(t, 'S-AGS').texto, L.tipoMov(t, 'S-AGS').signo], ['Traspaso de S-BD1', 1]);
  assert.deepStrictEqual([L.tipoMov(t, 'S-BD1').texto, L.tipoMov(t, 'S-BD1').signo], ['Traspaso a S-AGS', -1]);
  assert.strictEqual(L.tipoMov({de_uso: 'internal', a_uso: 'internal', de_almacen: 'S-AGS', a_almacen: 'S-AGS'}).texto, 'Cambio de lugar');
});

test('hace: hoy, ayer, días y semanas (hora de México)', () => {
  const ahora = '2026-11-24T22:00:00Z';                 // 24 nov 4 p. m. en México
  assert.strictEqual(L.hace('2026-11-24T15:00:00Z', ahora), 'hoy');
  assert.strictEqual(L.hace('2026-11-24T03:00:00Z', ahora), 'ayer');   // 23 nov 9 p. m. en México
  assert.strictEqual(L.hace('2026-11-09T18:45:28Z', ahora), 'hace 2 semanas');
  assert.strictEqual(L.hace('2026-11-18T17:41:39Z', ahora), 'hace 6 días');
  assert.strictEqual(L.hace(null, ahora), 'nunca');
});

test('semana de un movimiento', () => {
  assert.strictEqual(L.lunes('2026-11-24T03:00:00Z'), '2026-11-23');   // domingo 23? no: lunes 23 nov
  assert.strictEqual(L.semana('2026-11-23'), 'Semana del 23 al 29 nov');
  assert.strictEqual(L.semana('2026-10-26'), 'Semana del 26 oct al 1 nov');
});

test('cantidad legible', () => {
  assert.strictEqual(L.cantidad(1, 'PZA'), '1 pieza');
  assert.strictEqual(L.cantidad(3, 'PZA'), '3 piezas');
  assert.strictEqual(L.cantidad(434.89, 'm²'), '434.89 m²');
});

test('clase de existencia', () => {
  assert.strictEqual(L.clase({categoria: 'PASTITO / RESIDENCIAL', seguimiento: 'lot'}), 'pasto');
  assert.strictEqual(L.clase({categoria: 'SUNL / ATV', seguimiento: 'serial'}), 'vehiculos');
  assert.strictEqual(L.clase({categoria: 'SUNL', seguimiento: 'none'}), 'otros');
});

test('familia y variante: todas las ATV juntas', () => {
  const p = L.producto({nombre: '[ATV125-CR-VEC] ATV O CUATRIMOTO 125 CC (VERDE CAMU)', categoria: 'SUNL / ATV / 125 cc'});
  assert.deepStrictEqual([p.familia, p.variante, p.color], ['ATV', '125 cc', 'Verde Camu']);
  assert.deepStrictEqual([L.producto({nombre: 'X', categoria: 'SUNL / GO KART / 200 cc'}).familia, L.producto({nombre: 'X', categoria: 'SUNL / ATV / ELÉCTRICA'}).variante], ['Go Kart', 'Eléctrica']);
  const s = L.producto({nombre: 'SILLA ELECTRICA', categoria: 'SUNL'});
  assert.deepStrictEqual([s.familia, s.variante], ['Silla Electrica', '']);
});

test('serie corta: últimos 5 de un VIN', () => {
  assert.strictEqual(L.serieCorta('L0SSAAL08ST000535'), '00535');
  assert.strictEqual(L.serieCorta('SILLA-E-AGS-01'), 'SILLA-E-AGS-01');
  assert.strictEqual(L.serieCorta(''), '');
});

test('figura por familia o por nombre', () => {
  assert.strictEqual(L.figura('ATV', ''), 'atv');
  assert.strictEqual(L.figura('Go Kart', ''), 'gokart');
  assert.strictEqual(L.figura('Súper Patín', ''), 'patin');
  assert.strictEqual(L.figura('', '[X] MOTOCARRO NUEVO 200 CC (ROJO)'), 'motocarro');
  assert.strictEqual(L.figura('', 'MINI ATV O MINI CUATRIMOTO 50 CC'), 'atv');
  assert.strictEqual(L.figura('Accesorios', 'TOLDO'), 'caja');
});

test('muestra de color', () => {
  assert.deepStrictEqual(L.muestraColor('Azul Spider'), ['#2F6FD6']);
  assert.deepStrictEqual(L.muestraColor('Blanco Camu Maple'), ['#F4F4F0', '#6E6B45']);
  assert.deepStrictEqual(L.muestraColor('Extreme'), []);
});

test('semáforo de días', () => {
  assert.strictEqual(L.dias('2026-10-23T18:00:00Z', '2026-11-25T18:00:00Z'), 33);
  assert.deepStrictEqual([0, 30, 31, 90, 91, 365, 366].map(L.semaforo), ['verde', 'verde', 'amarillo', 'amarillo', 'naranja', 'naranja', 'rojo']);
});

test('modelo dentro del nombre', () => {
  assert.strictEqual(L.modelo('[SP1500-MI-RO] SÚPER PATÍN ELÉCTRICO 1500 W NUEVO IMPORTADO MARCA SUNL DE MEXICO, 60V12AH MIMI (ROJO)'), 'Mimi');
  assert.strictEqual(L.modelo('[SP1500-TR-NE] SÚPER PATÍN … DE MEXICO, 60V12AH TRIBILIN (NEGRO)'), 'Tribilin');
  assert.strictEqual(L.modelo('ATV 110 CC (ROJO)'), '');
});

test('nombre corto para Otros', () => {
  assert.strictEqual(L.nombreCorto('TOLDO PARA MOTOCARRO 150 CC, CON CACHUCHA HECHO DE PVC (BLANCO)'), 'Toldo Para Motocarro 150 cc');
  assert.strictEqual(L.nombreCorto('[X-1] PLATAFORMA (NEGRO)'), 'Plataforma');
});

test('figura: con familia manda la familia', () => {
  assert.strictEqual(L.figura('Accesorios', 'TOLDO PARA MOTOCARRO 150 CC (BLANCO)'), 'caja');
});

test('folio corto: lo de después de la clave', () => {
  assert.strictEqual(L.folioCorto('ATV200-RO/00010'), '00010');
  assert.strictEqual(L.folioCorto('ATV200-RO/T00001'), 'T00001');
  assert.strictEqual(L.folioCorto('CH-200/SIN/T06760'), 'T06760');
  assert.strictEqual(L.folioCorto('atv110-057'), 'atv110-057');
  assert.strictEqual(L.folioCorto(''), '');
});

test('categoría comercial: el modelo se deja como viene y la familia se acomoda', () => {
  const p = L.producto({nombre: 'X (AZUL)', categoria: 'SUNL / MINI ATV / Con encendido eléctrico'});
  assert.strictEqual(p.familia, 'Mini ATV');
  assert.strictEqual(p.variante, 'Con encendido eléctrico');
  assert.strictEqual(p.titulo, 'Mini ATV Con encendido eléctrico');
  assert.strictEqual(L.producto({nombre: 'X', categoria: 'SUNL / ATV / 125 Spider'}).variante, '125 Spider');
  assert.strictEqual(L.figura('Racer', ''), 'utv');
  assert.strictEqual(L.figura('Eléctricos', ''), 'patin');
});
