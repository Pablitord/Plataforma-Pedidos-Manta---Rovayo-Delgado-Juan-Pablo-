import path from "node:path";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";

const GRPC_PORT = Number(process.env.GRPC_PORT ?? 50051);

const definicion = protoLoader.loadSync(
    path.join(__dirname, "../proto/inventario.proto"),
    {
        keepCase: true,
        defaults: true
    }
);

const paquete = grpc.loadPackageDefinition(definicion) as any;

interface SolicitudStock {
    sku: string;
}

interface Stock {
    sku: string;
    disponible: number;
}

interface SolicitudReserva {
    sku: string;
    cantidad: number;
    clave : string;
}

interface Reserva {
    sku: string;
    reservado: number;
    restante: number;
}

const esperar = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms));

//agregamos variable para emular demora de las pausas del docker 
export const caos = {lentas : 0};

const reservasHechas = new Map<string, {
    sku: string;
    cantidad: number;
    reserva: Reserva;
}>();

export function iniciarGrpc(
    stock: Map<string, number>,
    retardoMs: number
) {

    async function consultarStock(
        call: grpc.ServerUnaryCall<SolicitudStock, Stock>,
        callback: grpc.sendUnaryData<Stock>
    ) {
        //if (retardoMs > 0) await esperar(retardoMs);
        

        const sku = call.request.sku;
        const disponible = stock.get(sku);

        if (disponible === undefined) {
            callback({
                code: grpc.status.NOT_FOUND,
                details: "SKU no encontrado: " + sku
            });
            return;
        }

        callback(null, { sku, disponible });
    }

    async function reservar(
        call: grpc.ServerUnaryCall<SolicitudReserva, Reserva>,
        callback: grpc.sendUnaryData<Reserva>
    ) {
        //if (retardoMs > 0) await esperar(retardoMs);
        let demora = retardoMs;
        if(caos.lentas > 0){
            caos.lentas --;
            demora = 3000;
            console.log("[Caos] esta reserva tarda 3s");
        }
        if (demora > 0) await esperar(demora);

        //validamos si la clave ya ha sido registrada
        //const { sku, cantidad } = call.request;
        
const { sku, cantidad, clave } = call.request;

if (!clave || !clave.trim()) {
    callback({
        code: grpc.status.INVALID_ARGUMENT,
        details: "La clave de idempotencia es obligatoria"
    });
    return;
}

const previa = reservasHechas.get(clave);

if (previa) {
    // Misma clave, pero datos diferentes
    if (previa.sku !== sku || previa.cantidad !== cantidad) {
        console.log(
            "[inventario] ALREADY_EXISTS: clave reutilizada con otros datos: " + clave
        );

        callback({
            code: grpc.status.ALREADY_EXISTS,
            details: "La clave ya fue utilizada con otro SKU o cantidad"
        });
        return;
    }

    console.log(
        "[inventario] clave repetida " + clave +
        ": se devuelve la reserva original"
    );

    callback(null, previa.reserva);
    return;
}

        

        if (!Number.isInteger(cantidad) || cantidad <= 0) {
            callback({
                code: grpc.status.INVALID_ARGUMENT,
                details: "La cantidad debe ser un entero mayor que 0"
            });
            return;
        }

        const disponible = stock.get(sku);

        if (disponible === undefined) {
            callback({
                code: grpc.status.NOT_FOUND,
                details: "SKU no encontrado: " + sku
            });
            return;
        }

        if (disponible < cantidad) {
            callback({
                code: grpc.status.FAILED_PRECONDITION,
                details: `Stock insuficiente para ${sku}. Disponible: ${disponible}`
            });
            return;
        }

        const restante = disponible - cantidad;

        stock.set(sku, restante);
        const reserva = {sku, reservado: cantidad, restante: disponible - cantidad};
        reservasHechas.set(clave, {sku, cantidad, reserva});
        console.log("reservadas" + cantidad + " de " + sku + " quedan " + reserva.restante + "clave: " + clave);
        callback(null, reserva);
       
        
    }

    const servidor = new grpc.Server();

    servidor.addService(
        paquete.inventario.Inventario.service,
        {
            consultarStock,
            reservar
        }
    );

    servidor.bindAsync(
        `0.0.0.0:${GRPC_PORT}`,
        grpc.ServerCredentials.createInsecure(),
        (err) => {
            if (err) {
                console.error("Error al iniciar gRPC:", err);
                return;
            }

            console.log(
                "gRPC de Inventario escuchando en el puerto " +
                GRPC_PORT
            );
        }
    );
}
