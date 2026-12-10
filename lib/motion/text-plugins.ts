// Loaded only from the lazy cursor-scramble module, so both plugins land in
// one deferred chunk and never in the first-load bundle.
import { SplitText } from "gsap/SplitText";
import { ScrambleTextPlugin } from "gsap/ScrambleTextPlugin";
import { gsap } from "./gsap-setup";

gsap.registerPlugin(SplitText, ScrambleTextPlugin);

export { SplitText };
