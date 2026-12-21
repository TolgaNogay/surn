import { afterEach, expect, it } from "vitest";
import { applyAppearance } from "./appearance-script";
import { HEAD_SCRIPT } from "./head-script";

afterEach(()=>{
 localStorage.removeItem("appearance");
 for(const key of ["font","size","density","accent","motion"])document.documentElement.removeAttribute("data-"+key);
});
it("restores all saved appearance preferences before rendering",()=>{
 localStorage.setItem("appearance",JSON.stringify({font:"system",size:"large",density:"compact",accent:"blue",motion:"reduced"}));
 applyAppearance();
 expect(document.documentElement.dataset).toMatchObject({font:"system",size:"large",density:"compact",accent:"blue",motion:"reduced"});
});
it("falls back on invalid saved settings and can run as an inline script",()=>{
 localStorage.setItem("appearance",JSON.stringify({font:"bad",size:9,accent:"purple"}));
 // The actual serialized function must not depend on module variables.
 new Function("("+applyAppearance.toString()+")()")();
 expect(document.documentElement.dataset).toMatchObject({font:"default",size:"default",accent:"purple",motion:"system"});
 expect(HEAD_SCRIPT).toContain(applyAppearance.toString());
 localStorage.setItem("appearance","invalid");
 applyAppearance();
 expect(document.documentElement.dataset.accent).toBe("default");
});
