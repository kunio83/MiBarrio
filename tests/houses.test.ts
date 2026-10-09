import test from 'node:test';
import assert from 'node:assert/strict';
import { coordinates, houseMapUrl, parseHousesCsv } from '../shared/houses';
test('imports Excel CSV with BOM, semicolon, quoted commas and vacant houses', () => {
  const rows = parseHousesCsv('\uFEFFcasa;nombre;latitud;longitud\r\n001;"Casa, del fondo";-34.9;-58.6\r\n002;Lote vacío;;');
  assert.equal(rows[0]!.code, '001'); assert.equal(rows[0]!.label, 'Casa, del fondo');
  assert.equal(rows[1]!.lat, null);
  assert.equal(parseHousesCsv('casa,nombre,latitud,longitud\n12,"Casa ""A""",,')[0]!.label, 'Casa "A"');
});
test('rejects duplicate codes, missing coordinate, malformed CSV and out of range location', () => {
  for (const text of ['casa,nombre,latitud,longitud\n1,Casa,,\n1,Otra,,', 'casa,nombre,latitud,longitud\n1,Casa,-34,', 'casa,nombre,latitud,longitud\n1,"Casa,,', 'casa,nombre,latitud,longitud\n1,Casa,91,0']) assert.throws(() => parseHousesCsv(text));
});
test('accepts map pins and coordinates, never treats camera position as the house', () => {
  assert.deepEqual(coordinates('-34.9, -58.6'), { lat: -34.9, lng: -58.6 });
  assert.deepEqual(coordinates('https://www.google.com/maps/search/?api=1&query=-34.9%2C-58.6'), { lat: -34.9, lng: -58.6 });
  assert.deepEqual(coordinates('https://www.google.com/maps/place/Casa/data=!3d-34.9!4d-58.6'), { lat: -34.9, lng: -58.6 });
  assert.deepEqual(coordinates('https://www.google.com/maps/search/-34.927686,+-58.607191?entry=tts'), { lat: -34.927686, lng: -58.607191 });
  assert.throws(() => coordinates('https://www.google.com/maps/@-34.9,-58.6,15z'));
  assert.throws(() => coordinates('https://maps.app.goo.gl/example'));
  assert.throws(() => coordinates('https://evil.example/maps?q=-34.9,-58.6'));
  assert.equal(houseMapUrl({ code: '1', label: 'Casa', lat: null, lng: null }), null);
});
