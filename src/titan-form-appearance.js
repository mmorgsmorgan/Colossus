/** Regular Titans share the player rig and retain three or fewer small silhouette accents. */
export const TITAN_FORMS={
 crest:{coat:'#b8e6f7',skin:'#376e9f',face:'#4480af',muzzle:'#bde9fc',eye:'#f4fcff',iris:'#185f8f',ink:'#163b59',accent:'#72bce7',signal:'#82eaff',decor:[
  [4,'gem',[0,.205,-.041],[.058,.100,.048],-.28,0,0],
  [4,'gem',[-.052,.169,-.053],[.031,.068,.041],-.31,0,.30],
  [4,'gem',[.052,.169,-.053],[.031,.068,.041],-.31,0,-.30]
 ]},
 stone:{coat:'#67665e',skin:'#b2a18b',face:'#a4937d',muzzle:'#80776b',eye:'#f3e9d2',iris:'#725139',ink:'#322f2b',accent:'#c1ae88',signal:'#e6c486',decor:[
  [5,'plate',[-.035,-.03,.015],[.124,.081,.107],.15,-.23,-.16],
  [8,'plate',[.035,-.03,.015],[.124,.081,.107],.15,.23,.16],
  [2,'plate',[0,-.018,.135],[.087,.066,.025],0,0,0]
 ]},
 ember:{coat:'#982f29',skin:'#7d3b27',face:'#ac5438',muzzle:'#a44531',eye:'#ffead0',iris:'#ed761b',ink:'#411e1a',accent:'#ff9e3c',signal:'#ff783e',decor:[
  [4,'gem',[-.078,.145,-.041],[.031,.076,.038],-.32,0,.42],
  [4,'gem',[.078,.145,-.041],[.031,.076,.038],-.32,0,-.42],
  [2,'gem',[0,.012,.155],[.035,.084,.025],0,0,0]
 ]},
 mist:{coat:'#a59fb8',skin:'#77758d',face:'#88819f',muzzle:'#beb8cb',eye:'#f1f3ff',iris:'#52668c',ink:'#37364c',accent:'#bacce5',signal:'#cbc3fb',decor:[
  [5,'gem',[-.065,-.017,-.021],[.049,.067,.103],-.65,0,-.48],
  [8,'gem',[.065,-.017,-.021],[.049,.067,.103],-.65,0,.48],
  [4,'gem',[0,.10,.117],[.019,.032,.016],0,0,0]
 ]}
};
export function visualTitanVariant(value){return Object.hasOwn(TITAN_FORMS,value)||['bone','relic','shadow','undying'].includes(value)?value:'yeti';}
export function titanVariantFor(actor){return visualTitanVariant(actor?.regularForm||actor?.undyingVariant);}
