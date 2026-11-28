const resources = {s1:[12,82], s2:[20,119], s3:[32,161], super:[100,0]};

function move(key, name, description, kind, timing, combat, extra={}) {
  const [start, duration] = timing;
  const [damage, speed, reach, height] = combat;
  const [cost, cooldown] = resources[key];
  return {key, name, description, kind, start, duration, damage, speed, reach, height,
    cost, cooldown, active:4, stun:15, hits:1, gap:7, level:'mid', ...extra};
}
function superMove(name, description, kind, timing, combat, extra={}) {
  return move('super',name,description,kind,timing,combat,{chip:2,launch:'super',...extra});
}
export const ROSTER = [
  {id:'hamel', name:'Hamel Husain', color:'#51e1dc', role:'Counterpuncher', taunt:'Let’s see your data.', speed:5.7,
    super:superMove('The Holdout Set','Fire a trace core that burns through one ordinary projectile. Guard the core or leap over it.','holdout',[22,55],[24,21,970,95],{pierce:1,radius:30}),
    moves:[
    move('s1','Look at the Data','Send a trace scanner straight through the dataset. Duck under the scan.','scan',[13,35],[11,13,790,147]),
    move('s2','Show Me the Prompt','Time the palm to turn one power back on its owner. Slow Shreya, reroute Bryan, or book Hugo on his own podcast.','prompt',[10,36],[14,0,127,91],{dash:11}),
    move('s3','Evals, Evals, Evals','Three evaluation waves. The failures keep coming.','eval',[14,46],[6,10,775,96],{hits:3, gap:8, stun:11,shortName:'Evals ×3'})]},
  {id:'shreya', name:'Shreya Shankar', color:'#b29aff', role:'Kick specialist', taunt:'Looks like slop to me.', speed:6.15,
    super:superMove('Reviewer Two','Step in with two revision kicks, then send the author flying with the final verdict. Guard the full string.','reviewer',[12,54],[6,0,149,102],{dash:9,hits:3,chip:1,strikes:[12,21,32],damageSteps:[6,7,17],stun:13}),
    moves:[
    move('s1','Peer Review','Two peer-reviewed papers sail toward the opponent. Revisions requested.','paper',[12,36],[6,11,770,115],{hits:2,gap:7,stun:10}),
    move('s2','Criteria Drift','Land a shifting rubric to temporarily slow their footwork.','drift',[16,43],[12,9,630,81],{slow:105}),
    move('s3','Quail Storm','Plant your back foot. Three quick kicks launch three quail. A missed volley leaves time for a counter.','quail',[14,50],[6,11,810,104],{hits:3,gap:9,osc:30,stun:11,shotHeights:[103,126,92],launchOffset:81})]},
  {id:'chris', name:'Chris Albon', color:'#ffb654', role:'Projectile specialist', taunt:'Do you even know what overfitting is?', speed:5.5,
    super:superMove('Shuffle Split','Deal a four-card fan. The gold card at the back launches anyone still standing.','shuffle',[13,49],[5,15,900,95],{hits:4,chip:1,gap:5,shotHeights:[72,133,112,94],damageSteps:[5,6,6,15],stun:9}),
    moves:[
    move('s1','Data Science Flashcards','Flick a fast study card. The answer is on the back.','card',[9,30],[10,16,960,145],{shortName:'Flashcards'}),
    move('s2','Python Cookbook','Lunge with a hardcover overhead. Standing guard catches it.','book',[15,40],[16,0,153,120],{level:'overhead',dash:7}),
    move('s3','Python For The Win','Cast a blue python with >>> win(), then a golden True on the higher lane.','python',[15,46],[10,12,900,82],{hits:2,gap:10,spread:41})]},
  {id:'hugo', name:'Hugo Bowne-Anderson', color:'#76d0ff', role:'Tempo controller', taunt:'Hey, let me pick your brain?', speed:6,
    super:superMove('Hot Mic','Hook a guest with the mic cable, reel them onto the show, then send them into the rafters. Guard the hook.','hotMic',[16,60],[6,20,700,102],{reel:22,stun:9,launch:false,finisher:{damage:23,stun:24,hits:2,launch:'super'}}),
    moves:[
    move('s1','Want to come on my podcast, bro?','An irresistible invitation briefly stuns the guest. Guard or jump the invitation.','mic',[12,34],[11,12,720,92],{stun:43,status:'booked',shortName:'Podcast invite'}),
    move('s2','Vanishing Gradient','Slip through projectiles during the dash and strike before the gradient disappears.','gradient',[10,40],[13,0,124,91],{dash:15,slip:true}),
    move('s3','One Last Question','A booming question pushes the guest back. Two short echoes follow from the microphone. Crouch beneath them.','question',[14,42],[11,14,900,100],{hits:3,radius:48,push:13,echoDelays:[56,80],echo:{damage:3,radius:19,push:2,stun:3,chip:0,reach:260,rise:46}})]},
  {id:'bryan', name:'Bryan Bischof', color:'#ff8773', role:'Movement trickster', taunt:'Hey, where are the error bars?', speed:5.6,
    moves:[
    move('s1','Every Street','Ravioli hauls the opponent through Berkeley. Miss one street and he turns around for lap two. Stand guard to block the high route. Down + S1 sends him low.','route',[12,37],[10,12,740,145],{tour:68,stun:18}),
    move('s2','Espresso Shot','A short espresso-fueled dash strike. Hit the brakes before the crash.','coffee',[7,34],[14,0,123,88],{dash:15}),
    move('s3','Math Is Art','Construct two oscillating curves that intersect the opponent.','math',[13,44],[11,11,850,92],{hits:2,gap:10,osc:47,stun:14})]},
  {id:'charles', name:'Charles Frye', color:'#7fee64', role:'Space controller', taunt:'Are you running on a CPU?', speed:5.75,
    super:superMove('Infinite Scale','Clones converge on the marked spot. Guard all four waves or leave the mark before the first copy strikes. The last copy uppercuts.','infiniteScale',[17,65],[5,0,545,86],{markRadius:85,hits:4,strikes:[17,25,34,46],damageSteps:[5,5,6,16],stun:14,chip:1,push:2}),
    moves:[
    move('s1','Put It in a Sandbox','Send a green cube that closes around the opponent on contact. Jump or guard it. A follow-up hit breaks the cube.','sandbox',[16,47],[10,11,705,82],{radius:20,stun:40,status:'sandboxed',shortName:'Sandbox'}),
    move('s2','Speculative Strike','Land the jab to confirm a body shot and uppercut. Block or slip the jab and Charles is open.','speculativeStrike',[8,40],[5,0,126,116],{confirmFirst:true,hits:3,strikes:[8,14,21],active:3,damageSteps:[5,5,9],reachSteps:[126,152,168],heightSteps:[116,80,112],stun:11,push:1.5,launch:'rising'})]},
  {id:'verrsane', name:'verrsane', color:'#6c4bff', role:'Shadow summoner', taunt:'Arise.', speed:7.8, normalDamageScale:1.8,
    super:superMove('ARISE','Drive both daggers into the floor. Three ranks of undead charge before Igris, Tusk and Beru finish the invasion. Six clean waves can KO a full-health opponent.','arise',[14,94],[18,0,1200,68],{markRadius:170,hits:6,strikes:[14,23,32,44,57,72],damageSteps:[18,18,20,21,25,56],stun:18,chip:3,push:1}),
    moves:[
    move('s1','Auto Mode','Send a shadow soldier with a flick of your twin blades. It chooses its own high or low lane. Match its guard height.','autoMode',[9,28],[21,17,980,147],{cost:8,cooldown:54}),
    move('s2','Shadow Exchange','Vanish through projectiles and cut from behind with both daggers. A miss leaves you open.','shadowExchange',[10,40],[28,0,170,91],{dash:18,slip:true,cost:13,cooldown:75}),
    move('s3','Aura Farm','Cross your daggers to charge gold meter with three grounded pulses. Jump in above the aura to interrupt.','auraFarm',[14,46],[11,0,330,40],{hits:3,strikes:[14,23,32],push:13,stun:8,charge:20,cost:18,cooldown:100})]}
];
export const fighterById = new Map(ROSTER.map(fighter => [fighter.id, fighter]));
export function fighterMoves(fighter) {
  return fighter.super ? [...fighter.moves, fighter.super] : fighter.moves;
}
export const moveByKind = new Map(ROSTER.flatMap(fighterMoves).map(move => [move.kind, move]));
moveByKind.set('routeLow', {...moveByKind.get('route'), kind:'routeLow', height:40, level:'low'});
