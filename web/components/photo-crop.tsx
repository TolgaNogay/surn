"use client";

import { DIconCamera } from "@dokedu/icons/react";
import { useEffect, useRef, useState } from "react";
import { FormDialog } from "@/components/form-dialog";
import { useText } from "@/lib/language";
import { squarePhoto } from "@/lib/photo";

export function PhotoCrop({file,rounded=true,onClose,onSave}:{file:File;rounded?:boolean;onClose:()=>void;onSave:(blob:Blob)=>Promise<void>}){
 const t=useText();
 const canvas=useRef<HTMLCanvasElement>(null);
 const [image,setImage]=useState<ImageBitmap>();
 const [failed,setFailed]=useState(false);
 const [crop,setCrop]=useState({zoom:1,x:50,y:50});
 useEffect(()=>{
 let active=true;
 let bitmap:ImageBitmap|undefined;
 createImageBitmap(file).then(pic=>{
 bitmap=pic;
 if(active)setImage(pic);else pic.close();
 }).catch(()=>{if(active)setFailed(true);});
 return ()=>{active=false;bitmap?.close();};
 },[file]);
 useEffect(()=>{
 if(!image||!canvas.current)return;
 const ctx=canvas.current.getContext("2d");
 if(!ctx)return;
 const cut=Math.min(image.width,image.height)/crop.zoom;
 ctx.fillStyle="#fff";ctx.fillRect(0,0,320,320);
 ctx.imageSmoothingQuality="high";
 ctx.drawImage(image,(image.width-cut)*crop.x/100,(image.height-cut)*crop.y/100,cut,cut,0,0,320,320);
 },[image,crop]);
 return <FormDialog icon={DIconCamera} title={t("profile.crop")} text={t("profile.cropText")} submitLabel={t("action.save")} submitDisabled={!image||failed} onClose={onClose} onSubmit={async()=>{await onSave(await squarePhoto(file,256,crop));onClose();}}>
 {()=> <div className="space-y-5">
 <div className={`mx-auto aspect-square w-full max-w-80 overflow-hidden border bg-muted ${rounded ? "rounded-full" : "rounded-2xl"}`}><canvas ref={canvas} width={320} height={320} className="block size-full" aria-label={t("profile.crop")}/></div>
 {failed&&<p role="alert" className="text-sm text-destructive">{t("error.photo_not_opened")}</p>}
 {(["zoom","x","y"] as const).map(key=><label key={key} className="flex items-center gap-4 text-sm"><span className="w-28 shrink-0">{t(key==="zoom"?"profile.zoom":key==="x"?"profile.horizontal":"profile.vertical")}</span><input className="w-full accent-primary" type="range" min={key==="zoom"?1:0} max={key==="zoom"?3:100} step={key==="zoom"?0.05:1} value={crop[key]} onChange={e=>setCrop({...crop,[key]:Number(e.target.value)})}/></label>)}
 </div>}
 </FormDialog>;
}
