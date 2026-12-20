export const channels = ["email","discord","telegram","slack","webhook","history"] as const;
export type Channel = typeof channels[number];
export const names = {
  email:"menu.email", discord:"menu.discord", telegram:"menu.telegram",
  slack:"menu.slack", webhook:"menu.webhook", history:"menu.history",
} as const;
export type Config = {
  Enabled:boolean; MentionHere?:boolean; Configured:boolean; Provider:string; Host:string; Port:number; User:string;
  From:string; To:string; Chat:string; Secret:string; Events:string[];
};
export type Delivery = { ID:number; Created:number; Finished:number; Provider:string; To:string; Channel:Channel; Event:string; Detail:string; State:string };
