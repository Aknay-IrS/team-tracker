/**
 * Desk buddy stylesheet: the walk cycle and every gag's choreography.
 * Rendered once through React's <style href precedence> (deduplicated), so it ships only with the buddy chunk.
 * Units inside the SVG are user units (the figure is a 32×40 box, feet on y=40).
 */

const G = (gag: string) => `.bd-fig[data-gag="${gag}"]`;
const A = (name: string) => `animation:${name} var(--bd-d) ease-in-out both;`;

export const BUDDY_CSS = `
.bd-fig{display:inline-block;line-height:0;--bd-peek:22px}
.bd-fig svg{display:block;overflow:visible;height:var(--bd-h,32px);width:calc(var(--bd-h,32px) * .8)}
.bd-fig[data-flip] svg{transform:scaleX(-1)}
.bd-fig text{font-family:inherit}
.bd-held{transform-origin:0 0}
.bd-kind-blob{--bd-peek:12px}

/* Walk cycle */
.bd-fig[data-mode="walk"] .bd-leg-l{animation:bd-swing .36s ease-in-out infinite alternate}
.bd-fig[data-mode="walk"] .bd-leg-r{animation:bd-swing .36s ease-in-out infinite alternate-reverse}
.bd-fig[data-mode="walk"] .bd-arm-l{animation:bd-swing-s .36s ease-in-out infinite alternate-reverse}
.bd-fig[data-mode="walk"] .bd-arm-r{animation:bd-swing-s .36s ease-in-out infinite alternate}
.bd-fig[data-mode="walk"] .bd-body{animation:bd-bob .18s ease-in-out infinite alternate}
.bd-fig[data-mode="walk"] .bd-kind-ghost .bd-body{animation:bd-float 1s ease-in-out infinite alternate;transform-origin:16px 24px}
.bd-fig[data-mode="walk"] .bd-kind-blob .bd-body{animation:bd-squish .36s ease-in-out infinite alternate}
.bd-fig[data-mode="walk"] .bd-kind-blob .bd-leg-l,.bd-fig[data-mode="walk"] .bd-kind-blob .bd-leg-r{animation-name:bd-swing-s}
.bd-tail{animation:bd-tail 1.3s ease-in-out infinite alternate}
.bd-blink{animation:bd-blink 2.4s steps(1) infinite}
@keyframes bd-swing{from{transform:rotate(-24deg)}to{transform:rotate(24deg)}}
@keyframes bd-swing-s{from{transform:rotate(-18deg)}to{transform:rotate(18deg)}}
@keyframes bd-bob{from{transform:translateY(0)}to{transform:translateY(-1.2px)}}
@keyframes bd-float{from{transform:translateY(0) rotate(-4deg)}to{transform:translateY(-2.6px) rotate(5deg)}}
@keyframes bd-squish{from{transform:scale(1.07,.9)}to{transform:scale(.95,1.06) translateY(-1.5px)}}
@keyframes bd-tail{from{transform:rotate(-10deg)}to{transform:rotate(12deg)}}
@keyframes bd-blink{0%,100%{opacity:1}50%{opacity:.25}}

/* Wave */
${G("wave")} .bd-arm-r{${A("bd-wave-arm")}}
${G("wave")} .bd-head{${A("bd-wave-head")}}
@keyframes bd-wave-arm{0%,100%{transform:rotate(0)}14%{transform:rotate(-150deg)}24%,44%,64%{transform:rotate(-122deg)}34%,54%,74%{transform:rotate(-162deg)}86%{transform:rotate(-150deg)}}
@keyframes bd-wave-head{0%,100%{transform:rotate(0)}18%,82%{transform:rotate(-9deg)}}

/* Coffee */
${G("coffee")} .bd-arm-r{${A("bd-coffee-arm")}}
${G("coffee")} .bd-held{${A("bd-coffee-mug")}}
${G("coffee")} .bd-head{${A("bd-coffee-head")}}
.bd-steam{animation:bd-steam 1.3s ease-out infinite}
@keyframes bd-coffee-arm{0%,100%{transform:rotate(0)}12%,30%{transform:rotate(-50deg)}42%,62%{transform:rotate(-145deg)}74%,88%{transform:rotate(-50deg)}}
@keyframes bd-coffee-mug{0%,100%{transform:rotate(0);opacity:0}6%{opacity:1}12%,30%{transform:rotate(50deg)}42%,62%{transform:rotate(112deg)}74%,88%{transform:rotate(50deg);opacity:1}96%{opacity:0}}
@keyframes bd-coffee-head{0%,36%,70%,100%{transform:rotate(0)}44%,62%{transform:rotate(-11deg)}}
@keyframes bd-steam{0%{transform:translateY(1px);opacity:0}30%{opacity:1}100%{transform:translateY(-3.5px);opacity:0}}

/* Trip over a tiny bug, then dust off */
${G("trip")} .bd-rig{${A("bd-trip-rig")}transform-origin:16px 40px}
${G("trip")} .bd-arm-r{${A("bd-trip-arm-r")}}
${G("trip")} .bd-arm-l{${A("bd-trip-arm-l")}}
${G("trip")} .bd-head{${A("bd-trip-head")}}
${G("trip")} .bd-bug{${A("bd-trip-bug")}}
${G("trip")} .bd-dust{${A("bd-trip-dust")}transform-box:fill-box;transform-origin:center}
@keyframes bd-trip-rig{0%,100%{transform:none}8%{transform:rotate(-5deg)}17%{transform:rotate(32deg)}25%,48%{transform:translate(3px,6px) rotate(84deg)}60%{transform:rotate(8deg)}66%{transform:none}}
@keyframes bd-trip-arm-r{0%,8%,32%,66%,90%,100%{transform:rotate(0)}17%{transform:rotate(-150deg)}72%,80%{transform:rotate(-38deg)}76%,84%{transform:rotate(-12deg)}}
@keyframes bd-trip-arm-l{0%,8%,32%,66%,90%,100%{transform:rotate(0)}17%{transform:rotate(150deg)}72%,80%{transform:rotate(-30deg)}76%,84%{transform:rotate(-8deg)}}
@keyframes bd-trip-head{0%,62%,100%{transform:none}68%,90%{transform:rotate(10deg)}}
@keyframes bd-trip-bug{0%,18%{opacity:0;transform:translateX(0)}24%{opacity:1}56%{opacity:1;transform:translateX(22px)}62%,100%{opacity:0;transform:translateX(26px)}}
@keyframes bd-trip-dust{0%,22%{opacity:0;transform:scale(.3)}28%{opacity:1}42%,100%{opacity:0;transform:scale(1.6)}}

/* TODO sign, crumpled and tossed */
${G("todo")} .bd-arm-r{${A("bd-todo-arm")}}
${G("todo")} .bd-held{${A("bd-todo-held")}}
${G("todo")} .bd-sign{${A("bd-todo-sign")}transform-origin:0 -12px}
${G("todo")} .bd-crumple{${A("bd-todo-crumple")}transform-origin:0 -5px}
${G("todo")} .bd-ball{${A("bd-todo-ball")}}
${G("todo")} .bd-head{${A("bd-todo-head")}}
@keyframes bd-todo-arm{0%,100%{transform:rotate(0)}10%,50%{transform:rotate(-165deg)}58%,66%{transform:rotate(-110deg)}72%{transform:rotate(-150deg)}82%{transform:rotate(-60deg)}92%{transform:rotate(0)}}
@keyframes bd-todo-held{0%,100%{transform:rotate(0)}10%,50%{transform:rotate(165deg)}58%,66%{transform:rotate(110deg)}72%{transform:rotate(150deg)}}
@keyframes bd-todo-sign{0%,4%{opacity:0;transform:scale(.6)}12%,48%{opacity:1;transform:none}58%,100%{opacity:0;transform:scale(.15) rotate(50deg)}}
@keyframes bd-todo-crumple{0%,50%{opacity:0;transform:scale(.2)}58%,71%{opacity:1;transform:none}72%,100%{opacity:0}}
@keyframes bd-todo-ball{0%,71%{opacity:0;transform:none}72%{opacity:1;transform:none}82%{transform:translate(9px,-12px)}96%{opacity:1;transform:translate(20px,30px)}100%{opacity:0;transform:translate(21px,30px)}}
@keyframes bd-todo-head{0%,100%{transform:none}16%,46%{transform:rotate(-10deg)}52%{transform:rotate(6deg)}56%{transform:rotate(-6deg)}60%{transform:rotate(6deg)}66%{transform:none}}

/* Nap */
${G("nap")} .bd-body{${A("bd-nap-body")}}
${G("nap")} .bd-leg-l,${G("nap")} .bd-leg-r{${A("bd-nap-leg")}}
${G("nap")} .bd-head{${A("bd-nap-head")}}
${G("nap")} .bd-zs{${A("bd-nap-zs")}}
${G("nap")} .bd-kind-blob .bd-body{animation-name:bd-nap-melt}
${G("nap")} .bd-kind-blob .bd-leg-l,${G("nap")} .bd-kind-blob .bd-leg-r{animation:none}
${G("nap")} .bd-kind-blob ~ .bd-zs{transform:translateY(6px)}
.bd-z{animation:bd-z 1.8s ease-out infinite;opacity:0}
@keyframes bd-nap-body{0%,100%{transform:none}12%,86%{transform:translateY(8px)}}
@keyframes bd-nap-leg{0%,100%{transform:none}12%,86%{transform:translateY(8px) rotate(-82deg)}}
@keyframes bd-nap-melt{0%,100%{transform:none}12%,86%{transform:scale(1.25,.72)}}
@keyframes bd-nap-head{0%,100%{transform:none}16%{transform:rotate(18deg)}30%,60%{transform:rotate(13deg)}45%,75%{transform:rotate(20deg)}84%{transform:rotate(16deg)}}
@keyframes bd-nap-zs{0%,14%{opacity:0}20%,82%{opacity:1}88%,100%{opacity:0}}
@keyframes bd-z{0%{transform:translate(0,0);opacity:0}20%{opacity:.9}100%{transform:translate(5px,-12px);opacity:0}}

/* Juggle */
${G("juggle")} .bd-arm-r{animation:bd-jug-r .45s ease-in-out infinite alternate}
${G("juggle")} .bd-arm-l{animation:bd-jug-l .45s ease-in-out infinite alternate}
${G("juggle")} .bd-head{${A("bd-jug-head")}}
${G("juggle")} .bd-balls{${A("bd-jug-show")}}
.bd-orbit{animation:bd-spin .9s linear infinite;transform-origin:16px 0}
@keyframes bd-jug-r{from{transform:rotate(-150deg)}to{transform:rotate(-112deg)}}
@keyframes bd-jug-l{from{transform:rotate(112deg)}to{transform:rotate(150deg)}}
@keyframes bd-jug-head{0%,100%{transform:none}10%,90%{transform:rotate(-12deg)}}
@keyframes bd-jug-show{0%,6%{opacity:0}12%,88%{opacity:1}96%,100%{opacity:0}}
@keyframes bd-spin{to{transform:rotate(360deg)}}

/* Drag a sticky note into place */
${G("sticky")} .bd-arm-r{${A("bd-sticky-arm")}}
${G("sticky")} .bd-rig{${A("bd-sticky-rig")}transform-origin:16px 40px}
${G("sticky")} .bd-note{${A("bd-sticky-note")}}
@keyframes bd-sticky-arm{0%,100%{transform:rotate(0)}10%,22%{transform:rotate(-58deg)}26%{transform:rotate(-36deg)}32%,40%{transform:rotate(-58deg)}44%{transform:rotate(-36deg)}50%,58%{transform:rotate(-58deg)}62%{transform:rotate(-36deg)}68%{transform:rotate(-50deg)}74%,82%{transform:rotate(-82deg)}78%,86%{transform:rotate(-58deg)}94%{transform:rotate(0)}}
@keyframes bd-sticky-rig{0%,22%,32%,40%,50%,58%,68%,100%{transform:none}26%,44%,62%{transform:rotate(-9deg)}}
@keyframes bd-sticky-note{0%{opacity:0;transform:translateX(10px)}8%,22%{opacity:1;transform:translateX(10px)}28%,40%{transform:translateX(6px)}46%,58%{transform:translateX(2px)}64%,92%{opacity:1;transform:translateX(-2px)}100%{opacity:0;transform:translateX(-2px)}}

/* Victory jump */
${G("jump")} .bd-rig{${A("bd-jump-rig")}transform-origin:16px 40px}
${G("jump")} .bd-arm-r{${A("bd-jump-arm-r")}}
${G("jump")} .bd-arm-l{${A("bd-jump-arm-l")}}
${G("jump")} .bd-spark{${A("bd-jump-spark")}transform-box:fill-box;transform-origin:center}
@keyframes bd-jump-rig{0%,100%{transform:none}12%{transform:scaleY(.82)}30%{transform:translateY(-14px) scaleY(1.05)}44%{transform:none}50%{transform:scaleY(.88)}62%{transform:translateY(-7px)}74%{transform:none}}
@keyframes bd-jump-arm-r{0%,12%,100%{transform:rotate(0)}26%,64%{transform:rotate(-165deg)}80%{transform:rotate(0)}}
@keyframes bd-jump-arm-l{0%,12%,100%{transform:rotate(0)}26%,64%{transform:rotate(165deg)}80%{transform:rotate(0)}}
@keyframes bd-jump-spark{0%,24%{opacity:0;transform:scale(.2)}34%{opacity:1;transform:scale(1.15)}52%,100%{opacity:0;transform:scale(.5)}}

/* Peek up from the bottom edge */
${G("peek")} .bd-rig{${A("bd-peek-rig")}}
${G("peek")} .bd-head{${A("bd-peek-head")}}
@keyframes bd-peek-rig{0%{transform:translateY(44px)}18%{transform:translateY(calc(var(--bd-peek) - 2px))}26%{transform:translateY(calc(var(--bd-peek) + 1px))}30%,74%{transform:translateY(var(--bd-peek))}84%{transform:translateY(calc(var(--bd-peek) - 2px))}94%,100%{transform:translateY(44px)}}
@keyframes bd-peek-head{0%,34%,62%,100%{transform:none}40%,56%{transform:scaleX(-1)}}

/* Clipboard: read, nod, tick */
${G("clipboard")} .bd-arm-r{${A("bd-clip-arm")}}
${G("clipboard")} .bd-held{${A("bd-clip-held")}}
${G("clipboard")} .bd-head{${A("bd-clip-head")}}
${G("clipboard")} .bd-check{${A("bd-clip-check")}stroke-dasharray:8}
@keyframes bd-clip-arm{0%,100%{transform:rotate(0)}12%,86%{transform:rotate(-75deg)}}
@keyframes bd-clip-held{0%,100%{transform:rotate(0);opacity:0}8%{opacity:1}12%,86%{transform:rotate(75deg);opacity:1}94%{opacity:0}}
@keyframes bd-clip-head{0%,100%{transform:none}14%,30%,42%,56%,80%{transform:rotate(12deg)}36%,50%{transform:rotate(22deg)}88%{transform:none}}
@keyframes bd-clip-check{0%,58%{stroke-dashoffset:8}72%,100%{stroke-dashoffset:0}}

/* Slip on a puddle */
${G("puddle")} .bd-rig{${A("bd-pud-rig")}transform-origin:12px 40px}
${G("puddle")} .bd-leg-l,${G("puddle")} .bd-leg-r{${A("bd-pud-leg")}}
${G("puddle")} .bd-arm-r{${A("bd-pud-arm-r")}}
${G("puddle")} .bd-arm-l{${A("bd-pud-arm-l")}}
${G("puddle")} .bd-head{${A("bd-pud-head")}}
${G("puddle")} .bd-puddle{${A("bd-pud")}transform-box:fill-box;transform-origin:center}
${G("puddle")} .bd-dizzy{${A("bd-pud-dizzy")}transform-origin:0 0}
@keyframes bd-pud-rig{0%,14%{transform:none}20%{transform:rotate(-18deg)}28%,54%{transform:translate(-2px,4px) rotate(-80deg)}66%{transform:rotate(-8deg)}72%,100%{transform:none}}
@keyframes bd-pud-leg{0%,14%,66%,100%{transform:none}20%{transform:rotate(-55deg)}28%,54%{transform:rotate(-28deg)}}
@keyframes bd-pud-arm-r{0%,14%,30%,100%{transform:none}22%{transform:rotate(-160deg)}}
@keyframes bd-pud-arm-l{0%,14%,30%,100%{transform:none}22%{transform:rotate(160deg)}}
@keyframes bd-pud-head{0%,72%,100%{transform:none}78%,92%{transform:rotate(16deg)}84%{transform:rotate(10deg)}88%{transform:rotate(18deg)}}
@keyframes bd-pud{0%{opacity:0;transform:scaleX(.2)}10%,84%{opacity:1;transform:none}100%{opacity:0;transform:scaleX(.6)}}
@keyframes bd-pud-dizzy{0%,28%{opacity:0;transform:rotate(0)}32%,52%{opacity:1}41%{transform:rotate(360deg)}56%,100%{opacity:0;transform:rotate(720deg)}}

/* Settings previews stay still when the device asks for reduced motion. */
@media (prefers-reduced-motion:reduce){.bd-preview *{animation:none!important}}
`;
