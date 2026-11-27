import { useEffect, useState } from "react";
import { listTickets, subscribeTickets } from "@/services/agentApi";
import type { Ticket } from "@/types/agent";

export function useTickets() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  useEffect(() => {
    const load = () => void listTickets().then(setTickets);
    load();
    const unsub = subscribeTickets(load);
    return () => void unsub();
  }, []);
  return tickets;
}
