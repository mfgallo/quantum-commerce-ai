import { useEffect, useState } from "react";
import { Send } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createTicket, listExamples, loadExample } from "@/services/agentApi";
import type { CustomerPlan, ExampleSummary, NewTicketInput, SellerType, Ticket, TicketCategory } from "@/types/agent";

const PLANS: CustomerPlan[] = ["padrao", "premium"];
const SELLER_TYPES: SellerType[] = ["loja_oficial", "vendedor"];
const CATEGORIES: TicketCategory[] = ["brinquedo", "game", "livro", "maquiagem", "outros"];
const MAX_TEXT = 4000; // MAX_TEXTO_CHARS no backend
const NONE = "nenhum"; // o Select do Radix não aceita valor vazio num item

type Values = {
  orderId: string;
  customerId: string;
  description: string;
  productName: string;
  category: string;
  price: string;
  plan: string;
  purchaseDate: string;
  openedDate: string;
  productDescription: string;
  seller: string;
  sellerType: string;
};
const EMPTY: Values = {
  orderId: "", customerId: "", description: "", productName: "", category: "", price: "", plan: "",
  purchaseDate: "", openedDate: "", productDescription: "", seller: "", sellerType: "",
};

export function TicketForm({ onCreated }: { onCreated: (t: Ticket) => void }) {
  const [v, setV] = useState<Values>(EMPTY);
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [examples, setExamples] = useState<ExampleSummary[]>([]);
  const [example, setExample] = useState("");

  useEffect(() => {
    listExamples().then(setExamples).catch(() => setExamples([])); // sem backend o formulário continua utilizável
  }, []);

  const set = (k: keyof Values) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));
  const pick = (k: keyof Values) => (val: string) => setV((p) => ({ ...p, [k]: val === NONE ? "" : val }));

  async function fillExample() {
    if (!example) return;
    try {
      const d = await loadExample(example); // a coluna `classe` (gabarito) nunca vem do servidor
      setV({
        orderId: d.orderId ?? "",
        customerId: d.customerId ?? "",
        description: d.description,
        productName: d.productName ?? "",
        category: d.category ?? "",
        price: d.price ?? "",
        plan: d.plan ?? "",
        purchaseDate: d.purchaseDate ?? "",
        openedDate: d.openedDate ?? "",
        productDescription: d.productDescription ?? "",
        seller: d.seller ?? "",
        sellerType: d.sellerType ?? "",
      });
      setError(undefined);
    } catch {
      setError("Não foi possível carregar o exemplo. O backend está rodando?");
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const description = v.description.trim();
    if (description.length < 10) return setError("Descreva o que aconteceu (mínimo de 10 caracteres).");
    if (description.length > MAX_TEXT) return setError(`O texto passa de ${MAX_TEXT} caracteres.`);
    setError(undefined);
    setSubmitting(true);
    const input: NewTicketInput = {
      orderId: v.orderId.trim() || undefined,
      customerId: v.customerId.trim() || undefined,
      description,
      productName: v.productName.trim() || undefined,
      category: (v.category || undefined) as TicketCategory | undefined,
      price: v.price.trim() || undefined,
      plan: (v.plan || undefined) as CustomerPlan | undefined,
      purchaseDate: v.purchaseDate || undefined,
      openedDate: v.openedDate || undefined,
      productDescription: v.productDescription.trim() || undefined,
      seller: v.seller.trim() || undefined,
      sellerType: (v.sellerType || undefined) as SellerType | undefined,
    };
    const t = await createTicket(input);
    setV(EMPTY);
    setSubmitting(false);
    onCreated(t);
  }

  const optional = (id: string, value: string, options: string[], onChange: (s: string) => void) => (
    <Select value={value || NONE} onValueChange={onChange}>
      <SelectTrigger id={id}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>Não informar</SelectItem>
        {options.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
      </SelectContent>
    </Select>
  );

  return (
    <form onSubmit={onSubmit} className="space-y-3" autoComplete="off">
      <div className="space-y-1.5 rounded-lg border border-dashed p-3">
        <Label htmlFor="example">Carregar um chamado de exemplo</Label>
        <div className="flex gap-2">
          <Select value={example} onValueChange={setExample}>
            <SelectTrigger id="example" className="min-w-0 flex-1"><SelectValue placeholder="Escolha um exemplo…" /></SelectTrigger>
            <SelectContent className="max-h-72">
              {examples.map((x) => <SelectItem key={x.id} value={x.id}>{x.id} · {x.resumo}…</SelectItem>)}
            </SelectContent>
          </Select>
          <Button type="button" variant="outline" onClick={fillExample} disabled={!example}>Carregar</Button>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="description">O que aconteceu? <span className="text-destructive">*</span></Label>
        <Textarea id="description" rows={5} maxLength={MAX_TEXT} placeholder="Conte o que aconteceu com a sua compra." value={v.description} onChange={set("description")} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="orderId">Número do pedido</Label>
          <Input id="orderId" maxLength={20} placeholder="opcional" value={v.orderId} onChange={set("orderId")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="customerId">Código do cliente</Label>
          <Input id="customerId" maxLength={40} placeholder="ex.: C0097 (ativa a memória)" value={v.customerId} onChange={set("customerId")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="price">Valor da compra (R$)</Label>
          <Input id="price" inputMode="decimal" placeholder="ex.: 190,62" value={v.price} onChange={set("price")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="purchaseDate">Data da compra</Label>
          <Input id="purchaseDate" type="date" value={v.purchaseDate} onChange={set("purchaseDate")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="openedDate">Data de abertura</Label>
          <Input id="openedDate" type="date" value={v.openedDate} onChange={set("openedDate")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="plan">Seu plano</Label>
          {optional("plan", v.plan, PLANS, pick("plan"))}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="category">Categoria do produto</Label>
          {optional("category", v.category, CATEGORIES, pick("category"))}
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="productName">Produto</Label>
        <Input id="productName" maxLength={120} placeholder="opcional" value={v.productName} onChange={set("productName")} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="productDescription">Descrição do anúncio</Label>
        <Input id="productDescription" maxLength={500} placeholder="opcional" value={v.productDescription} onChange={set("productDescription")} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="seller">Vendedor</Label>
          <Input id="seller" maxLength={120} placeholder="opcional" value={v.seller} onChange={set("seller")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sellerType">Tipo de vendedor</Label>
          {optional("sellerType", v.sellerType, SELLER_TYPES, pick("sellerType"))}
        </div>
      </div>

      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <Button type="submit" disabled={submitting} className="w-full">
        <Send className="size-4" /> {submitting ? "Enviando…" : "Abrir chamado"}
      </Button>
    </form>
  );
}
