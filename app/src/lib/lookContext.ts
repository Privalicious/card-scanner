import { createContext, useContext } from "react";
import { DEFAULT_THEME, type ThemeName } from "./theme";

export const LookContext = createContext<{ name: ThemeName; setLook: (name: ThemeName) => void }>({
  name: DEFAULT_THEME,
  setLook: () => {},
});

export const useLook = () => useContext(LookContext);
