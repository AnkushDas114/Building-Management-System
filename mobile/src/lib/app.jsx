import { createContext, useContext } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { toast } from "./toast";
import { light } from "./theme";

export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

export const ThemeContext = createContext({ colors: light, dark: false, toggleDark: () => {} });
export const useTheme = () => useContext(ThemeContext);

export function useData(path, options = {}) {
  return useQuery({ queryKey: [path], queryFn: () => api(path), ...options });
}

/** Write request that refreshes every list on success and shows the outcome. */
export function useAction(success) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ path, method = "POST", body }) => api(path, { method, body }),
    onSuccess: () => {
      client.invalidateQueries();
      if (success) toast.success(success);
    },
    onError: (e) => {
      if (!Object.keys(e.fields || {}).length) toast.error(e.message);
    },
  });
}
