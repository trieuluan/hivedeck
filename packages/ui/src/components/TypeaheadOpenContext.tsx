import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type TypeaheadMenuSource = "mention" | "slash";

export type TypeaheadOpenContextType = {
  isOpen: boolean;
  activeMenu: TypeaheadMenuSource | null;
  setIsOpen: (open: boolean) => void;
  setMenuOpen: (source: TypeaheadMenuSource, open: boolean) => void;
  isMenuOpen: (source: TypeaheadMenuSource) => boolean;
};

export const TypeaheadOpenContext = createContext<
  TypeaheadOpenContextType | undefined
>(undefined);

export function TypeaheadOpenProvider({ children }: { children: ReactNode }) {
  const [openMenus, setOpenMenus] = useState<
    Record<TypeaheadMenuSource, boolean>
  >({
    mention: false,
    slash: false,
  });
  const [legacyOpen, setLegacyOpen] = useState(false);

  const setMenuOpen = useCallback(
    (source: TypeaheadMenuSource, open: boolean) => {
      setOpenMenus((prev) =>
        prev[source] === open ? prev : { ...prev, [source]: open },
      );
    },
    [],
  );

  const isMenuOpen = useCallback(
    (source: TypeaheadMenuSource) => openMenus[source],
    [openMenus],
  );

  const activeMenu: TypeaheadMenuSource | null = openMenus.slash
    ? "slash"
    : openMenus.mention
      ? "mention"
      : null;

  const isOpen = legacyOpen || openMenus.mention || openMenus.slash;

  const value = useMemo(
    () => ({
      isOpen,
      activeMenu,
      setIsOpen: setLegacyOpen,
      setMenuOpen,
      isMenuOpen,
    }),
    [isOpen, activeMenu, setMenuOpen, isMenuOpen],
  );

  return (
    <TypeaheadOpenContext.Provider value={value}>
      {children}
    </TypeaheadOpenContext.Provider>
  );
}

export function useTypeaheadOpen() {
  const context = useContext(TypeaheadOpenContext);
  if (context === undefined) {
    throw new Error(
      "useTypeaheadOpen must be used within a TypeaheadOpenProvider",
    );
  }
  return context;
}
