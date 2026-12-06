import path from "node:path"
import * as grpc from "@grpc/grpc-js"
import * as protoLoader from "@grpc/proto-loader"

const INVENTARIO_GRPC = process.env.INVENTARIO_GRPC ?? "localhost:50051";
const PLAZO_MS = Number(process.env.TIMEOUT_MS ?? 3000);

const definicion = protoLoader.loadSync(path.join(__dirname, "../proto/inventario.proto"), {
    keepCase: true, //se van a usar los mismos campos del contrato
    defaults: true, // si un campo llega o no tiene valor, por defecto 0
});

const paquete = grpc.loadPackageDefinition(definicion) as any;

const inventario = new paquete.inventario.Inventario(INVENTARIO_GRPC, grpc.credentials.createInsecure());

export function llamar<T>(metodo: string, peticion: object): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const plazo = new Date(Date.now() + PLAZO_MS);
        inventario[metodo](peticion,{ deadline: plazo },
            (err: grpc.ServiceError | null, respuesta: T) => {
                if (err)  reject(err);
                else resolve(respuesta);
            }
        );
    });
}

const REINTENABLES = [grpc.status.UNAVAILABLE, grpc.status.DEADLINE_EXCEEDED];
const esperar = (ms: number) =>new Promise<void>((r) => setTimeout(r, ms));

export async function llamarConReintento<T>(metodo: string, peticion: object, intentos = 3): Promise<T> {
    for (let intento = 1; ; intento++) {
        try{
            return await llamar<T>(metodo, peticion);
        }catch (e) {
            const err = e as grpc.ServiceError;
            if(!REINTENABLES.includes(err.code) || intento === intentos) throw e;
                const tope = 200 * 2 ** (intento - 1);
                const espera = Math.round(tope / 2 + Math.random() * (tope / 2));
                console.warn(
                    "[pedidos] intento " + intento + " de " + metodo + ": " +
                    grpc.status[err.code] + "; reintento en: " + espera + "ms"
                );
                await esperar(espera);
            
        }
    }
}
const HTTP_DE: Record<number, number> = {
    [grpc.status.INVALID_ARGUMENT]: 400,
    [grpc.status.NOT_FOUND]: 404,
    [grpc.status.FAILED_PRECONDITION]: 409,
    [grpc.status.ALREADY_EXISTS]: 422,
    [grpc.status.UNAVAILABLE]: 503,
    [grpc.status.DEADLINE_EXCEEDED]: 504
};


export function aHTTP(e:unknown){
    const err = e as grpc.ServiceError;
    if (typeof err.code !== "number"){
        return { status: 500, cuerpo: { error: "ERROR_INTERNO", motivo: String(e) } };
    }
    return {status: HTTP_DE[err.code] ?? 502, cuerpo: {error: grpc.status[err.code], motivo: err.details}};
}