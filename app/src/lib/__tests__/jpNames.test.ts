jest.mock("../db", () => ({ getMeta: jest.fn() }));
import { englishFor, setJpNames, translateLines } from "../jpNames";

beforeAll(() => setJpNames({ "ピカチュウ": "Pikachu", "リザードン": "Charizard", "リザードンex": "Charizard ex", "博士の研究": "Professors Research" }));

test("reads Japanese names as their English catalog names", () => {
  expect(englishFor("リザードン ex")).toBe("Charizard ex");
  expect(englishFor("たねピカチュウHP70")).toBe("Pikachu");
  expect(englishFor("博士の研宄")).toBe("Professors Research"); // one misread kanji
  expect(englishFor("Pikachu")).toBeNull();
  expect(englishFor("たね")).toBeNull();
});

test("only Japanese lines are replaced", () => {
  const out = translateLines([{ text: "リザードンex", x: 0, y: 0, width: 1, height: 1 }, { text: "SV2a 006/165", x: 0, y: 9, width: 1, height: 1 }]);
  expect(out.map((l) => l.text)).toEqual(["Charizard ex", "SV2a 006/165"]);
});
