const test = require("node:test");
const assert = require("node:assert");
const { chunk } = require("../src/chunk");

test("texto con párrafos se agrupa y respeta el tamaño", () => {
  const text = Array.from({ length: 30 }, (_, i) => `Párrafo ${i}. ` + "palabra ".repeat(40)).join("\n\n");
  const out = chunk(text);
  assert.ok(out.length > 1);
  assert.ok(out.every((c) => c.length <= 900 + 125));
});

test("texto sin saltos dobles (típico de PDF) también se parte", () => {
  const text = "Una frase de ejemplo bastante larga para el test. ".repeat(200);
  const out = chunk(text);
  assert.ok(out.length > 5);
  assert.ok(out.every((c) => c.length <= 900 + 125));
});

test("texto corto devuelve un solo fragmento y vacío devuelve ninguno", () => {
  assert.deepStrictEqual(chunk("hola mundo"), ["hola mundo"]);
  assert.deepStrictEqual(chunk("   \n\n  "), []);
});
