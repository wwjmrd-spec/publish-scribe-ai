import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { expandMathTokens, mathTokensToText, tokenizeOmml } from "./omml.ts";

const doc = `<w:body><w:p><w:r><w:t>where </w:t></w:r><m:oMath><m:sSub><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sub><m:r><m:t>B,1</m:t></m:r></m:sub></m:sSub></m:oMath><w:r><w:t> is</w:t></w:r></w:p>` +
  `<w:p><m:oMathPara><m:oMath><m:f><m:num><m:r><m:t>R+1</m:t></m:r></m:num><m:den><m:r><m:t>V</m:t></m:r></m:den></m:f></m:oMath></m:oMathPara></w:p></w:body>`;

Deno.test("every Word equation becomes a token, none are dropped", () => {
  const maths: { html: string; text: string }[] = [];
  const xml = tokenizeOmml(doc, maths);
  assertEquals(maths.length, 2);
  assert(!xml.includes("<m:oMath"));
  assertEquals((xml.match(/\[\[WWMATH:\d+\]\]/g) || []).length, 2);
});

Deno.test("inline subscript and display fraction render", () => {
  const maths: { html: string; text: string }[] = [];
  tokenizeOmml(doc, maths);
  const inline = maths.find((m) => m.text === "xB,1")!;
  assertStringIncludes(inline.html, "<sub>");
  const frac = maths.find((m) => m.text === "R+1V")!;
  assertStringIncludes(frac.html, "ww-math-display");
  assertStringIncludes(frac.html, "border-bottom");
  const html = expandMathTokens("<p>where [[WWMATH:1]] is</p>", maths);
  assert(!html.includes("[[WWMATH"));
  assertEquals(mathTokensToText("a [[WWMATH:1]] b", maths), "a xB,1 b");
});
