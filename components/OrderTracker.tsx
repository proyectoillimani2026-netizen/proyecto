"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CustomerCourierMap } from "@/components/CustomerCourierMap";
import { money, paymentLabel, statusLabel, whatsappHref } from "@/lib/format";
import type { DiningMode, Order, OrderStatus } from "@/lib/types";

function stepsFor(mode: DiningMode): OrderStatus[] {
  return mode === "delivery" ? ["received", "preparing", "ready", "out_for_delivery", "delivered"] : ["received", "preparing", "ready", "delivered"];
}

function stepName(status: OrderStatus, mode: DiningMode) {
  if (status === "ready" && mode === "pickup") return "Listo para retirar";
  if (status === "delivered" && mode === "pickup") return "Retirado";
  return statusLabel[status];
}

export function OrderTracker({ initial, isAdmin: initialAdmin = false }: { initial: Order; isAdmin?: boolean }) {
  const [order, setOrder] = useState(initial);
  const [isAdmin, setIsAdmin] = useState(initialAdmin);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => setIsAdmin(data.user?.role === "admin"))
      .catch(() => setIsAdmin(false));
  }, []);

  useEffect(() => {
    if (order.status === "delivered" || order.status === "cancelled") return;
    const timer = setInterval(async () => {
      const response = await fetch(`/api/orders/${order.id}`, { cache: "no-store" });
      const data = await response.json();
      if (data.order) {
        setOrder((current) => ({
          ...data.order,
          deliveryPin: data.order.deliveryPin || current.deliveryPin,
          courierLat: Number.isFinite(data.order.courierLat) ? data.order.courierLat : current.courierLat,
          courierLng: Number.isFinite(data.order.courierLng) ? data.order.courierLng : current.courierLng,
          courierAt: data.order.courierAt || current.courierAt,
        }));
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [order.id, order.status]);

  const steps = stepsFor(order.mode);
  const current = steps.indexOf(order.status);
  const customerWhatsapp = whatsappHref(order.phone);

  async function updateRequest(action: "approve_whatsapp" | "remove_item", productId?: string) {
    setUpdating(true);
    setError("");
    try {
      const response = await fetch(`/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, text: productId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo actualizar la solicitud.");
      setOrder(data.order);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo actualizar la solicitud.");
    } finally {
      setUpdating(false);
    }
  }

  return (
    <main className="narrow">
      <article className="panel">
        <p><Link className="btn ghost" href="/">Volver a la tienda</Link></p>
        <p className="eyebrow">Pedido {order.code}</p>
        <h1>{order.status === "cancelled" ? "Pedido cancelado" : order.status === "pending_payment" ? "Falta el pago" : statusLabel[order.status]}</h1>
        <p className="muted">{order.customerName} · {order.mode === "delivery" ? order.address : "Retiro en el local"}</p>
        {order.source === "whatsapp" && order.status === "pending_approval" ? (
          <p className="banner">{isAdmin ? "Solicitud de WhatsApp: revisá los productos y aprobala para enviarla a cocina." : "El local está revisando tu pedido. Te avisaremos por WhatsApp cuando lo actualice."}</p>
        ) : null}
        {isAdmin && order.source === "whatsapp" ? <p>WhatsApp del cliente: {customerWhatsapp ? <a href={customerWhatsapp} target="_blank" rel="noreferrer">{order.phone}</a> : order.phone}</p> : null}
        {order.status === "pending_payment" && order.mpInitPoint ? (
          <p className="banner">Mercado Pago todavía no confirmó el pago. <a href={order.mpInitPoint}><b>Pagar ahora</b></a></p>
        ) : null}
        {order.status !== "cancelled" && order.status !== "pending_payment" && order.status !== "pending_approval" ? (
          <div className="timeline">
            {steps.map((step, index) => (
              <div key={step} className={index < current ? "step done" : index === current ? "step done current" : "step"}>
                <i />
                <span>{stepName(step, order.mode)}</span>
              </div>
            ))}
          </div>
        ) : null}
        {order.status !== "pending_approval" ? <CustomerCourierMap order={order} /> : null}
        <ul>
          {order.items.map((item) => (
            <li key={item.productId}>
              {item.quantity} × {item.name}
              {isAdmin && order.source === "whatsapp" && order.status === "pending_approval" ? (
                <>{" "}<button className="text-btn" type="button" disabled={updating} onClick={() => updateRequest("remove_item", item.productId)}>Quitar</button></>
              ) : null}
            </li>
          ))}
        </ul>
        {error ? <p className="error">{error}</p> : null}
        {isAdmin && order.source === "whatsapp" && order.status === "pending_approval" ? (
          <button className="btn wide" type="button" disabled={updating} onClick={() => updateRequest("approve_whatsapp")}>
            {updating ? "Actualizando..." : "Aprobar y enviar a cocina"}
          </button>
        ) : null}
        {order.mode === "delivery" && order.deliveryPin ? (
          <div className="delivery-code">
            <p>Código para el repartidor</p>
            <strong>{order.deliveryPin}</strong>
            <p>Dáselo cuando te entregue el pedido. Sin estos 4 números no queda como entregado.</p>
          </div>
        ) : null}
        <div className="total-row grand"><span>Total</span><b>{money(order.total)}</b></div>
        <p className="muted">{order.status === "pending_approval" ? "El pedido todavía no está confirmado; no se enviará a cocina hasta que el local lo apruebe." : order.paymentMethod === "cash" ? "Efectivo al recibir. El pedido ya está confirmado y se paga cuando llega." : `Mercado Pago · ${paymentLabel[order.paymentStatus]}`}</p>
        {order.notes ? <p>Nota: {order.notes}</p> : null}
        <p><Link className="btn ghost" href="/">Volver a la tienda</Link></p>
      </article>
    </main>
  );
}
