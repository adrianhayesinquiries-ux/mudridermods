import{c as e}from"./index-ByG3KMXG-v40.js";/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const r=e("Compass",[["path",{d:"m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z",key:"9ktpf1"}],["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}]]),a="assist-all",l=["aline-game-assist","city-stairs-assist","ground-skills-assist","natural-assist","skills-park-assist","rampage-assist"],c=t=>(t+1)%3,i=(t=0)=>{try{const s=localStorage.getItem(`${a}-level`);if(s==="0"||s==="1"||s==="2")return Number(s)}catch{}return t},n=t=>{try{localStorage.setItem(`${a}-level`,String(t));for(const s of l)localStorage.removeItem(`${s}-level`),localStorage.removeItem(s)}catch{}};export{r as C,i as l,c as n,n as s};
