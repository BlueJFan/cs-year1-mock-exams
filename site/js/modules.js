// Module registry. To publish papers for a module, set its `manifest` path;
// its files must be named `<prefix>mock_01.json` to `<prefix>mock_10.json`.
// Prefixes keep routes and saved attempts separate between modules.
export const MODULES = [
  { id: 'foc', name: 'Foundation Of Computing Mock Papers', prefix: '', manifest: '../exams/manifest.json' },
  { id: 'cs', name: 'Computer Systems Mock Papers', prefix: 'cs_', manifest: '../exams_cs/manifest.json' },
  { id: 'logic', name: 'Logic Mock Papers (ELA)',prefix: 'logic_', manifest: null },
];

export const moduleRoute = (module) => `#/module/${module.id}`;

/** The module that owns an exam ID, or undefined. */
export const moduleOf = (examId) => MODULES.find((m) =>
  examId.startsWith(m.prefix) && /^mock_(0[1-9]|10)$/.test(examId.slice(m.prefix.length)));

export const allowedFiles = (module) =>
  Array.from({ length: 10 }, (_, i) => `${module.prefix}mock_${String(i + 1).padStart(2, '0')}.json`);
