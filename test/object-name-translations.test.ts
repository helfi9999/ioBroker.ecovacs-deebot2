import assert from "node:assert/strict";
import test from "node:test";

import {
  englishObjectNames,
  translatedObjectNames,
  localizedObjectName,
} from "../src/ioBroker/objectNameTranslations";

const languages = [
  "en",
  "de",
  "ru",
  "pt",
  "nl",
  "fr",
  "it",
  "es",
  "pl",
  "uk",
  "zh-cn",
];

void test("all object names provide eleven translations", () => {
  const entries = Object.entries(translatedObjectNames);

  assert.equal(entries.length, 185);

  for (const [german] of entries) {
    const name = localizedObjectName(german) as Record<string, string>;

    for (const language of languages) {
      assert.ok(
        typeof name[language] === "string" && name[language].trim().length > 0,
        `Missing ${language} translation for ${german}`,
      );
    }

    assert.equal(name.de, german);

    if (Object.hasOwn(englishObjectNames, german)) {
      assert.equal(name.en, englishObjectNames[german]);
    }
  }
});

void test("unknown object names preserve German and English fallback", () => {
  assert.deepEqual(localizedObjectName("Unbekannte Bezeichnung"), {
    en: "Unbekannte Bezeichnung",
    de: "Unbekannte Bezeichnung",
  });
});
