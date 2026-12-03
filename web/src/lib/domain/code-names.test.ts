import { describe, expect, it } from "vitest";
import { codeNameBase, firstFreeName, NAMED_CODE, nameLetters } from "./code-names";

describe("the names of the codes the site makes", () => {
  it("are the last name's first three letters, the kind and the day, as the owners' example", () => {
    expect(codeNameBase(nameLetters("Jessica Smith"), "RS", "2026-12-03")).toBe("SMI-RS-1203");
    expect(codeNameBase(nameLetters("José Hernández"), "LR", "2027-01-09")).toBe("HER-LR-0109");
  });

  it("take the last word that is a name, without accents, and stand in for a missing one", () => {
    expect(nameLetters("Mary Ann O'Neil")).toBe("ONE");
    expect(nameLetters("John Smith Jr.")).toBe("SMI");
    expect(nameLetters("Cher")).toBe("CHE");
    expect(nameLetters("Bo Li")).toBe("LI");
    expect(nameLetters("  ", "jane.doe@example.com")).toBe("JAN");
    expect(nameLetters("", "")).toBe("VIS");
  });

  it("take a number when the name is taken, another year's included", () => {
    expect(firstFreeName("SMI-RS-1203", [])).toBe("SMI-RS-1203");
    expect(firstFreeName("SMI-RS-1203", ["SMI-RS-1203"])).toBe("SMI-RS-1203-2");
    expect(firstFreeName("SMI-RS-1203", ["SMI-RS-1203", "SMI-RS-1203-2", "SMI-RS-1203-4"])).toBe("SMI-RS-1203-3");
    for (const name of ["SMI-RS-1203", "LI-CC-0101-12", "VIS-MB-1231"]) expect(name).toMatch(NAMED_CODE);
    expect("SPRING-RS-2026").not.toMatch(NAMED_CODE);
  });
});
