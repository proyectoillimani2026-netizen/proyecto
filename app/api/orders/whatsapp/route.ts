import { getSession } from "@/lib/auth";
import { readDb, updateDb } from "@/lib/db";
import { distanceKm, whatsappHref } from "@/lib/format";
import { geocode } from "@/lib/geo";
import { jsonError } from "@/lib/http";
import { createOrder, HttpError, type CreateOrderInput } from "@/lib/orders";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as CreateOrderInput;
    const mode = body.mode === "pickup" ? "pickup" : "delivery";
    const db = await readDb();
    if (!whatsappHref(db.restaurant.phone)) {
      throw new HttpError(503, "El local no tiene un número de WhatsApp válido. Configuralo en Administración > Local > Teléfono.");
    }

    let deliveryDistance = 0;
    let destinationLat: number | undefined;
    let destinationLng: number | undefined;
    if (mode === "delivery") {
      const place = await geocode(String(body.address || ""));
      if (!place) throw new HttpError(400, "No encontramos esa dirección. Probá con calle, número y Mendoza.");
      deliveryDistance = distanceKm(db.restaurant.latitude, db.restaurant.longitude, place.lat, place.lng);
      destinationLat = place.lat;
      destinationLng = place.lng;
    }

    const session = await getSession();
    const { order, whatsappUrl } = await updateDb((current) => {
      const order = createOrder(current, {
        ...body,
        mode,
        paymentMethod: "cash",
        distanceKm: deliveryDistance,
        destinationLat,
        destinationLng,
        customerId: session?.role === "customer" ? session.sub : undefined,
      }, { whatsappRequest: true });

      const orderUrl = new URL(`/pedido/${order.id}`, request.url).toString();
      const address = mode === "delivery" ? `Dirección: ${order.address}` : "Retiro en el local";
      const items = order.items.map((item) => `${item.quantity} x ${item.name}`).join("\n");
      const message = [
        `Hola, quiero hacer el pedido ${order.code}:`,
        `Cliente: ${order.customerName}`,
        `Teléfono: ${order.phone}`,
        items,
        address,
        order.notes ? `Notas: ${order.notes}` : "",
        `Total estimado: $${order.total.toLocaleString("es-AR")}`,
        "Solicitud pendiente de aprobación; todavía no está en cocina.",
        `Ver y seguir el pedido: ${orderUrl}`,
      ].filter(Boolean).join("\n");
      const whatsappUrl = whatsappHref(current.restaurant.phone, message);
      if (!whatsappUrl) throw new HttpError(503, "El local no tiene un número de WhatsApp válido. Configuralo en Administración > Local > Teléfono.");
      return { order, whatsappUrl };
    });

    return Response.json({ order, whatsappUrl });
  } catch (error) {
    return jsonError(error);
  }
}
