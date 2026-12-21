"use client";

import { applyAppearance } from "./appearance-script";
import { useSyncExternalStore } from "react";

export const defaults = { font: "default", size: "default", density: "default", accent: "default", motion: "system" };
export type Preferences = typeof defaults;
export const choices = {font:["default","system","serif"],size:["small","default","large"],density:["compact","default","comfortable"],accent:["default","blue","purple","rose"],motion:["system","reduced"]};

function snapshot(){try{return localStorage.getItem("appearance")||"";}catch{return "";}}
function subscribe(listener:()=>void){
 const update=()=>{applyAppearance();listener();};
 window.addEventListener("storage",update);window.addEventListener("appearance",update);
 return ()=>{window.removeEventListener("storage",update);window.removeEventListener("appearance",update);};
}
export function useAppearance(){
 const raw=useSyncExternalStore(subscribe,snapshot,()=>"");
 let saved:Partial<Preferences>={};try{saved=JSON.parse(raw)||{};}catch{}
 const value={...defaults};
 for(const key of Object.keys(defaults) as (keyof Preferences)[]){
 if(choices[key].includes(saved[key]||""))value[key]=saved[key]!;
 }
 function save(next:Preferences){
 try{localStorage.setItem("appearance",JSON.stringify(next));}catch{}
 applyAppearance(next);
 window.dispatchEvent(new Event("appearance"));
 }
 return {value,save,reset:()=>save({...defaults})};
}
