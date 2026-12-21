export function applyAppearance(override?: Record<string,string>){
 let saved: Record<string,string>={};
 try {saved=JSON.parse(localStorage.getItem("appearance")||"{}")||{};}catch{}
 if(override) saved=override;
 const valid={font:["default","system","serif"],size:["small","default","large"],density:["compact","default","comfortable"],accent:["default","blue","purple","rose"],motion:["system","reduced"]};
 for(const [key,values] of Object.entries(valid)){
 document.documentElement.setAttribute("data-"+key,values.includes(saved[key])?saved[key]:(key==="motion"?"system":"default"));
 }
 const root=document.documentElement;
 const d=root.dataset;
 const style=root.style;
 const fonts:Record<string,string>={system:'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',serif:'Georgia, "Times New Roman", serif'};
 if(fonts[d.font||""]){style.setProperty("--font-inter-tight",fonts[d.font!]);style.fontFamily=fonts[d.font!];}
 else{style.removeProperty("--font-inter-tight");style.removeProperty("font-family");}
 style.fontSize=({small:"14px",large:"18px"} as Record<string,string>)[d.size||""]||"";
 const spacing=({compact:"0.22rem",comfortable:"0.28rem"} as Record<string,string>)[d.density||""];
 if(spacing)style.setProperty("--spacing",spacing);else style.removeProperty("--spacing");
 const dark=root.classList.contains("dark");
 const colors:Record<string,string> = dark?{blue:"#93c5fd",purple:"#c4b5fd",rose:"#f9a8d4"}:{blue:"#2563eb",purple:"#7c3aed",rose:"#be185d"};
 const color=colors[d.accent||""];
 for(const key of ["--primary","--ring","--sidebar-primary","--sidebar-ring"]){
 if(color)style.setProperty(key,color);else style.removeProperty(key);
 }
 for(const key of ["--primary-foreground","--sidebar-primary-foreground"]){
 if(color)style.setProperty(key,dark?"#111827":"#ffffff");else style.removeProperty(key);
 }
 let motion=document.getElementById("surn-motion-preference");
 if(!motion){motion=document.createElement("style");motion.id="surn-motion-preference";document.head.appendChild(motion);}
 motion.textContent=d.motion==="reduced"?"*,*::before,*::after{animation-duration:0.01ms!important;animation-iteration-count:1!important;transition-duration:0.01ms!important;scroll-behavior:auto!important}":"";
}
