import { useMemo } from "react";
import { ReactFlow, Background, Controls, Handle, Position, MarkerType, type Node, type Edge, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Bot, Database, Flag, GitBranch, Play, Wrench, Send } from "lucide-react";
import { cn } from "@/lib/utils";
import { GRAPH_EDGES, GRAPH_NODES } from "@/services/graphDefinition";
import type { GraphNode, NodeId, NodeVisualStatus } from "@/types/agent";

type Data = { node: GraphNode; status: NodeVisualStatus; count: number };

const icons = { terminal: Flag, llm: Bot, retriever: Database, tool: Wrench, router: GitBranch, action: Send };

const statusCls: Record<NodeVisualStatus, string> = {
  pending: "border-status-pending/50 text-muted-foreground",
  running: "border-status-running text-foreground bg-status-running/10 animate-node-pulse",
  done: "border-status-done text-foreground bg-status-done/10",
  error: "border-status-error text-foreground bg-status-error/10",
  skipped: "border-dashed border-status-pending/40 text-muted-foreground opacity-40",
};
const dotCls: Record<NodeVisualStatus, string> = {
  pending: "bg-status-pending",
  running: "bg-status-running animate-pulse",
  done: "bg-status-done",
  error: "bg-status-error",
  skipped: "bg-status-pending",
};

function AgentNode({ data }: NodeProps<Node<Data>>) {
  const { node, status, count } = data;
  const Icon = node.id === "__start__" ? Play : icons[node.kind];
  const terminal = node.kind === "terminal";
  const h = "!size-1.5 !border-0 !bg-border";
  return (
    <div className={cn("relative flex cursor-pointer items-center gap-2 border-2 bg-card px-3 py-2 font-mono text-xs transition-all hover:brightness-110", terminal ? "rounded-full" : "rounded-lg", statusCls[status], terminal ? "min-w-[90px] justify-center" : "min-w-[200px]")}>
      <Handle type="target" position={Position.Top} className={h} />
      <Handle type="source" position={Position.Bottom} id="b" className={h} />
      <Handle type="source" position={Position.Left} id="l-s" className={h} style={{ top: "70%" }} />
      <Handle type="target" position={Position.Left} id="l-t" className={h} style={{ top: "30%" }} />
      <Handle type="source" position={Position.Right} id="r-s" className={h} style={{ top: "30%" }} />
      <Handle type="target" position={Position.Right} id="r-t" className={h} style={{ top: "70%" }} />
      <Icon className="size-3.5 shrink-0" />
      <span className="truncate">{node.label}</span>
      {!terminal && <span className={cn("ml-auto size-2 shrink-0 rounded-full", dotCls[status])} />}
      {count > 1 && <span className="absolute -right-2 -top-2 rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">×{count}</span>}
    </div>
  );
}
const nodeTypes = { agent: AgentNode };

export function TraceGraph({
  statuses, counts, traversed, activeEdges, dark, onNodeClick,
}: {
  statuses: Record<NodeId, NodeVisualStatus>;
  counts: Record<string, number>;
  traversed: Set<string>;
  activeEdges: Set<string>;
  dark: boolean;
  onNodeClick: (id: NodeId) => void;
}) {
  const nodes: Node<Data>[] = useMemo(
    () => GRAPH_NODES.map((n) => ({ id: n.id, type: "agent", position: n.position, data: { node: n, status: statuses[n.id], count: counts[n.id] ?? 0 }, draggable: false })),
    [statuses, counts],
  );
  const edges: Edge[] = useMemo(
    () =>
      GRAPH_EDGES.map((e) => {
        const on = traversed.has(e.id);
        const active = activeEdges.has(e.id);
        const color = active ? "var(--status-running)" : on ? "var(--status-done)" : "var(--status-pending)";
        return {
          id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle, targetHandle: e.targetHandle,
          label: e.label, animated: on || active, type: e.targetHandle === "r-t" ? "smoothstep" : "default",
          style: { stroke: color, strokeWidth: on || active ? 2.2 : 1.2, opacity: on || active ? 1 : 0.45, strokeDasharray: e.conditional && !on ? "4 4" : undefined },
          markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
          labelBgPadding: [4, 2] as [number, number],
          labelBgBorderRadius: 4,
        };
      }),
    [traversed, activeEdges],
  );
  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      fitView
      fitViewOptions={{ padding: 0.15 }}
      colorMode={dark ? "dark" : "light"}
      nodesConnectable={false}
      proOptions={{ hideAttribution: true }}
      onNodeClick={(_, n) => onNodeClick(n.id as NodeId)}
      minZoom={0.4}
    >
      <Background gap={18} size={1} />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}
