import HousieGame from "../games/HousieGame.jsx";
import BingoGame from "../games/BingoGame.jsx";
import DoodleGame from "../games/doodle/DoodleGame.jsx";

// Add future games here: metadata + component, without changing the room shell.
export const GAME_REGISTRY = {
  housie: { id: "housie", title: "Housie", subtitle: "Classic ticket game", icon: "H", component: HousieGame },
  bingo: { id: "bingo", title: "Bingo", subtitle: "Number challenge", icon: "B", component: BingoGame },
  doodle: { id: "doodle", title: "Doodle Detective", subtitle: "Draw, guess, decode", icon: "D", component: DoodleGame },
};

export const GAME_LIST = Object.values(GAME_REGISTRY);
