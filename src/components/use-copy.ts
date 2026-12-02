"use client";
import { useToast } from "@/components/toast";

/**
 * Copies text to the clipboard and says so in a toast ("Address copied"), or what to do when the browser refuses.
 * For text that is also on screen, so "Select it" is always a way forward. Needs a ToastProvider above it (AppShell
 * and the portal layout mount one).
 */
export function useCopy() {
  const { toast } = useToast();
  return async (text: string, copied: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ message: copied });
    } catch {
      toast({ message: "Couldn't copy. Select it." });
    }
  };
}
