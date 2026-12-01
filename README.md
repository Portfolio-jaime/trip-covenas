# Coveñas 2026–27

Sitio del viaje familiar a Coveñas (Sucre, Colombia): **cuentas claras por persona**, un
**planeador de ruta en Tesla** con simulador y asistente de IA, una página para el **día de viaje**
en la carretera, y todo con datos en vivo.

![Terraform](https://img.shields.io/badge/IaC-Terraform-7B42BC?logo=terraform&logoColor=white)
![AWS](https://img.shields.io/badge/AWS-Lambda%20%C2%B7%20CloudFront%20%C2%B7%20S3-FF9900?logo=amazonaws&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![Groq](https://img.shields.io/badge/IA-Groq-F55036)
![Frontend](https://img.shields.io/badge/Frontend-HTML%20%C2%B7%20CSS%20%C2%B7%20JS%20planos-0E5C63)

**🌊 Sitio en vivo:** https://covenas.taxopsapp.com/
**API (JSON):** https://4ykqwctvr7.execute-api.us-east-1.amazonaws.com/api/summary

| Dónde | Qué hay |
|---|---|
| [`/`](https://covenas.taxopsapp.com/) | Inicio: cuenta regresiva, estado del recaudo y accesos |
| [`/cuentas.html`](https://covenas.taxopsapp.com/cuentas.html) | Balance por grupo y persona, gastos, abonos y cuánto falta de la cabaña |
| [`/tesla.html`](https://covenas.taxopsapp.com/tesla.html) | Simulador de ruta, plan B si falla un cargador, asistente con IA |
| [`/viaje.html`](https://covenas.taxopsapp.com/viaje.html) | Día de viaje: dónde van, alertas de gasolina y carga, paradas, avisos al grupo de WhatsApp; funciona sin señal |

---

## Qué hace

**Cuentas**
- La cabaña ($7.500.000 COP: 6 noches a $1.250.000) se reparte **por noche y por persona**, no parejo: quien
  llega o se va distinto paga proporcional, sin casos especiales.
- Cada grupo familiar ve lo que le corresponde, lo abonado, lo que falta y si está al día.
- **Cuotas por persona**: el abono de cada familia cubre primero al principal y lo que sobra pasa a
  los demás, así se ve cuánto debe cada uno. Se calcula en la hoja
  ([`docs/cuotas-por-persona.md`](docs/cuotas-por-persona.md)).
- Los gastos variables se registran en la hoja y se reparten entre quienes participan.
- **Copiar para WhatsApp**: un botón arma el resumen de lo que falta por familia y por persona,
  listo para pegar en el grupo (en el celular abre el menú de compartir).
- **Revisar en la hoja**: la página avisa de posibles errores de digitación (fechas en el futuro,
  abonos sin fecha, nombres que no están en Personas, controles de Cuotas distintos de 0).

**Ruta Tesla (Medellín ⇄ Coveñas, Model Y RWD)**
- Simula dónde cargar, cuánto tardas y con cuánta batería llegas, ida y regreso.
- Compara escenarios y muestra qué pasa **si falla cada cargador** (Fátima es el punto crítico).
- Un asistente con IA, con búsqueda web, responde dudas y propone planes que el simulador corre.
- Se apoya en reportes reales de otros conductores, no solo en estimaciones de ficha técnica.

**Día de viaje (para el celular en la carretera)**
- Con el GPS (o eligiendo el punto a mano) muestra km recorridos, km que faltan, entre qué pueblos
  van y la llegada aproximada. Sirve de ida y de regreso.
- Alertas según el carro: tramos largos sin gasolina, próximo cargador confirmado para el Tesla,
  peajes cerca. Vibra cuando aparece una alerta roja.
- Próximas paradas (gasolina, carga, comida, peajes) con botón para ir en Google Maps.
- Botones que abren WhatsApp con el mensaje listo: salimos, dónde vamos (con ubicación), paramos,
  ¿comemos?, problema, llegamos. Ubicación en vivo y llamadas: las del grupo de WhatsApp.
- **Funciona sin señal** si se abrió una vez antes de salir (service worker).

## Arquitectura

```mermaid
flowchart LR
    Familia(["Familia"]) --> CF["CloudFront + S3<br/>sitio estático"]
    Familia --> API["API Gateway"]
    API --> L1["Lambda summary"]
    API --> L2["Lambda chat"]
    L1 --> Sheet[("Google Sheets<br/>solo lectura")]
    L2 --> Groq["Groq<br/>gpt-oss-120b + búsqueda web"]
    L1 -.-> SSM["SSM<br/>claves"]
    L2 -.-> SSM
```

El detalle (flujos, simulador, asistente, modelo de datos, seguridad, CI/CD, costos y la propuesta
de mover los datos fuera de Sheets) está en [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md).

## Stack

| Capa | Tecnología |
|---|---|
| Frontend | HTML, CSS y JS planos, sin build; multipágina |
| Entrega | S3 privado + CloudFront (dominio propio en Cloudflare) |
| API | API Gateway HTTP API + Lambda Python 3.12 |
| Datos de cuentas | Google Sheets leído con una Service Account de solo lectura |
| IA | Groq (`openai/gpt-oss-120b` con `browser_search`) |
| Secretos | SSM Parameter Store (`SecureString`), fuera de Terraform |
| IaC | Terraform, state remoto en S3 |
| CI/CD | GitHub Actions con OIDC (sin llaves de AWS en GitHub) |

## Estructura

```
.
├── frontend/
│   ├── index.html          # inicio
│   ├── cuentas.html        # dashboard de cuentas
│   ├── tesla.html          # ruta Tesla
│   ├── site.css            # estilos compartidos (claro/oscuro)
│   ├── tesla.css           # estilos de la página Tesla
│   ├── tesla.js            # motor del simulador, UI y chat
│   ├── tesla-data.js       # datos y supuestos de la ruta Tesla
│   ├── viaje.html          # día de viaje
│   ├── viaje.css, viaje.js # estilos y lógica del día de viaje
│   ├── viaje-data.js       # ruta y paradas (generado por scripts/construir-datos-viaje.py)
│   ├── sw.js               # guarda el día de viaje para usarlo sin señal
│   └── config.js           # URL del API
├── lambda/
│   ├── handler.py          # GET /api/summary: lee la hoja, calcula balances y avisos
│   ├── chat.py             # POST /api/chat: asistente con Groq
│   └── tests/              # pruebas (python3 -m unittest discover -s lambda/tests)
├── scripts/
│   └── construir-datos-viaje.py  # regenera frontend/viaje-data.js (OSRM + OpenStreetMap)
├── infra/                  # Terraform (S3, CloudFront, Lambdas, API, IAM, OIDC)
├── docs/
│   ├── ARQUITECTURA.md     # diagramas y decisiones
│   ├── cuotas-por-persona.md
│   ├── sheet/              # Apps Script que crea la pestaña Cuotas
│   └── google-service-account-setup.md
├── .github/workflows/      # terraform-plan (PR) y terraform-apply (main)
└── Gastos_Covenas.xlsx     # instantánea histórica; la fuente real es la hoja en vivo
```

## Puesta en marcha

Requisitos: AWS CLI con SSO, Terraform, `direnv` (el `.envrc` carga el perfil de AWS y la cuenta de
GitHub correctos) y Python 3 con `pip`.

1. **Clave de la Service Account de Google** → SSM. Ver
   [`docs/google-service-account-setup.md`](docs/google-service-account-setup.md).
2. **Clave de Groq** (gratis en console.groq.com) → SSM, sin pegarla en chats ni en código:

   ```bash
   read -rs "GROQ_KEY?Token de Groq: "
   aws ssm put-parameter --region us-east-1 --name "/covenas-dashboard/groq-api-key" \
     --type SecureString --value "$GROQ_KEY" --overwrite; unset GROQ_KEY
   ```

   Sin esta clave el chat responde 503 y el resto del sitio funciona normal.
3. **Desplegar.** Abre un PR: el plan corre solo. Al mergear a `main`, `terraform apply` espera la
   aprobación en el entorno `production`. A mano: [`infra/README.md`](infra/README.md).
4. **Invalidar la caché** de CloudFront si cambiaste una página que ya existía:

   ```bash
   aws cloudfront create-invalidation --profile ai-platform \
     --distribution-id E1WUSE93CI7IOX --paths "/*"
   ```

5. **Datos del día de viaje** (opcional, solo si cambia la ruta o se quieren paradas más recientes):
   `python3 scripts/construir-datos-viaje.py`. Usa solo la librería estándar y consulta OSRM y
   OpenStreetMap una vez; el resultado queda versionado para que la página funcione sin señal.

## Datos y privacidad

- **Las cuentas se editan en Google Sheets**, no en este repo. `Gastos_Covenas.xlsx` es solo una
  copia histórica y está desactualizada.
- Los chats de WhatsApp usados para calibrar el simulador **no se versionan** (ver `.gitignore`):
  contienen datos de terceros. El simulador solo guarda los reportes ya anonimizados en
  `frontend/tesla-data.js`.
- Las paradas del día de viaje vienen de **OpenStreetMap** (© colaboradores, licencia ODbL): pueden
  faltar estaciones o restaurantes en tramos rurales, y la página lo advierte. Los cargadores del
  Tesla se cruzan con los reportes de conductores de `tesla-data.js`.
- Hay una propuesta para sacar los datos de Sheets y Drive hacia DynamoDB:
  [`docs/ARQUITECTURA.md` §9](docs/ARQUITECTURA.md#9-decisión-pendiente-dónde-viven-los-datos).

## Pendientes

- **Asistente para las cuentas** ("¿cuánto debe Grupo Sandra?") con los datos en vivo, reusando el
  del Tesla.
- **Registrar abonos y gastos desde el celular** y que se escriban en la hoja (diseño en
  [`docs/ARQUITECTURA.md` §9](docs/ARQUITECTURA.md#9-decisión-pendiente-dónde-viven-los-datos)).
- **Mover las cuentas fuera de Google Sheets/Drive** (propuesta: DynamoDB con formularios y PIN
  familiar). Decidido dejarlo para después; el diseño y los pasos están en
  [`docs/ARQUITECTURA.md` §9](docs/ARQUITECTURA.md#9-decisión-pendiente-dónde-viven-los-datos).
- **Hacer el repo privado** y, si se quiere, reescribir el historial: aún contiene exportaciones de
  WhatsApp que ya no se versionan.
- Revisar el permiso de enlace de la hoja de cálculo.

## Costo

Pensado para quedar en la capa gratuita de AWS y de Groq con el tráfico de una familia. Hay un
presupuesto de 1 USD/mes con alerta por correo como red de seguridad. Detalle por servicio en
[`docs/ARQUITECTURA.md` §8](docs/ARQUITECTURA.md#8-costos-y-límites).

## Apagado

El sitio es temporal: después del viaje (~enero 2027) se destruye con `terraform destroy` y se
limpian a mano las claves de SSM y los registros DNS. Pasos completos en
[`docs/ARQUITECTURA.md` §11](docs/ARQUITECTURA.md#11-apagado-después-del-viaje). La hoja de cálculo
no se borra: son los datos reales de la familia.

## Convenciones

- Cada recurso de AWS lleva etiquetas vía `default_tags` (`Project`, `ManagedBy=terraform`, ...).
- Los commits van firmados con `Signed-off-by` y sin atribución a herramientas.
- Cambios por PR; el apply a producción siempre pasa por aprobación manual.
