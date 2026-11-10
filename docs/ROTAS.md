# Referência de rotas

Base URL: **`/api/v1`** (exceto onde indicado).

Prefixo completo em dev: `http://localhost:3333/api/v1`

Documentação interativa: **http://localhost:3333/docs** (Swagger UI)

---

## Autenticação e permissões

Todas as rotas `/api/v1` exigem o header `Authorization: Bearer <access_token>`, **exceto**
`POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout` e `GET /convites/:token/aceitar`.

| Método | Rota | Body | Observação |
|--------|------|------|------------|
| POST | `/auth/login` | `email`, `senha` | Retorna `access_token` (15 min), `refresh_token` (30 dias) e `usuario.perfil` |
| POST | `/auth/refresh` | `refresh_token` | Novo `access_token` |
| POST | `/auth/logout` | `refresh_token` | Revoga o refresh token |
| GET | `/auth/me` | — | Usuário logado + `perfil: { papel, nivel, permissoes }` |

O **papel** do usuário é o maior cargo que ele tem entre as organizações
(`visitante` < `usuario` < `administrador` < `desenvolvedor`), reconhecido pelo **nome** do cargo
(sem acento/maiúsculas). Quem não tem cargo em nenhuma organização não acessa nada.
Sem a permissão da rota, a API responde **403**. A matriz fica em `app/Utils/Permissoes.ts`:

| Papel mínimo | O que libera |
|---|---|
| visitante | Leitura (`GET`) de jardins, dispositivos, sensores, atuadores, automações, leituras, alertas e tipos |
| usuário | Ligar/desligar atuadores (`POST /atuadores/:id/acionar`) e criar/arquivar alertas |
| administrador | Criar/editar/remover jardins, dispositivos, sensores, atuadores e automações; gerenciar usuários; listar cargos e organizações; enviar convites |
| desenvolvedor | Tudo: também cargos, organizações (e vínculos), planos, tipos de sensor/dispositivo e leituras manuais (`POST/PUT/DELETE /leituras*`) |

Ninguém atribui (em usuários ou convites) um cargo acima do seu, nem altera/remove um usuário de cargo acima do seu.

### Escopo por organização

O **desenvolvedor** vê e gerencia tudo. Os demais só enxergam o que pertence às organizações de que
participam (`app/Services/EscopoOrganizacao.ts`), seguindo a cadeia
organização → jardim → dispositivo → sensor/atuador → automação/leitura; alertas têm `id_organizacao` próprio.

- **Listar/ver:** registros das organizações do usuário. Um id de outra organização responde **404**.
- **Criar/editar/remover:** exige o cargo com a permissão **naquela organização** (admin em uma e
  visitante em outra só gerencia na primeira); fora dela, **403**.
- **Organizações:** cada um lista só as suas.
- **Usuários:** o administrador vê só usuários vinculados às organizações que administra; quem tem cargo
  acima do seu (desenvolvedor, pelo maior cargo do usuário) fica oculto. Na edição, só os vínculos dessas
  organizações são trocados; os de outras são preservados. Remover um usuário que também está em outra
  organização remove apenas o vínculo — a conta continua lá.
- **Convites:** só para organizações que o remetente administra.

---

## Sistema

| Método | Rota | Descrição |
|--------|------|-----------|
| GET | `/` | Health check `{ hello: "world" }` |
| GET | `/docs` | Interface Swagger UI |
| GET | `/docs/openapi.yaml` | Especificação OpenAPI 3 |
| POST | `/webhook/deploy/:token` | Deploy automático (token = `WEBHOOK_SECRET`) |

---

## Usuários — `/usuarios`

| Método | Rota | Body (JSON) |
|--------|------|-------------|
| GET | `/usuarios` | — |
| POST | `/usuarios` | `nome`, `email`, `senha`, `ativo?` |
| GET | `/usuarios/:id` | — |
| PUT | `/usuarios/:id` | `nome?`, `email?`, `ativo?` |
| DELETE | `/usuarios/:id` | Soft delete |

---

## Jardins — `/jardins`

| Método | Rota | Body (JSON) |
|--------|------|-------------|
| GET | `/jardins` | — |
| POST | `/jardins` | `nome`, `idOrganizacao?`, `descricao?`, `localizacao?` |
| GET | `/jardins/:id` | — |
| PUT | `/jardins/:id` | `nome?`, `descricao?`, `localizacao?` (`idOrganizacao?` só desenvolvedor) |
| DELETE | `/jardins/:id` | Soft delete |

Todo jardim pertence a uma organização, e o criador é sempre o usuário logado:

- **Listar/ver:** jardins das organizações de que o usuário participa (o desenvolvedor vê todos).
- **Criar:** quem administra **uma** organização tem o jardim vinculado a ela automaticamente (o
  `idOrganizacao` enviado é ignorado). Quem administra mais de uma informa `idOrganizacao` (uma delas).
  O desenvolvedor escolhe qualquer organização.
- **Editar/remover:** exige cargo de administrador (ou acima) **na organização do jardim**.

---

## Dispositivos — `/dispositivos`

| Método | Rota | Body (JSON) |
|--------|------|-------------|
| GET | `/dispositivos` | — |
| POST | `/dispositivos` | `idJardim`, `idTipoDispositivo`, `identificador`, `protocolo`, `status`, `mqttTopicoBase`, `nome?`, `firmwareVersao?` |
| GET | `/dispositivos/:id` | — |
| PUT | `/dispositivos/:id` | campos do dispositivo |
| DELETE | `/dispositivos/:id` | Soft delete |

---

## Sensores — `/sensores`

| Método | Rota | Body (JSON) |
|--------|------|-------------|
| GET | `/sensores` | — |
| POST | `/sensores` | `idDispositivo`, `idTipoSensor`, `mqttTopicoLeitura`, `nome?`, `imagemUrl?`, `localizacao?` |
| GET | `/sensores/:id` | — |
| PUT | `/sensores/:id` | `nome?`, `estadoAtual?`, `valorAtual?`, `imagemUrl?`, `localizacao?` |
| DELETE | `/sensores/:id` | Soft delete |

**Importante:** `mqttTopicoLeitura` deve ser igual ao tópico MQTT do ESP32 (`sensor_esp`, `sensor_clima`, etc.).

---

## Leituras — `/leituras`

Os `POST`/`PUT`/`DELETE` de leituras (testes e simulação) exigem token de um **desenvolvedor**.
O ESP32 não usa estas rotas: ele publica no MQTT.

| Método | Rota | Body / Query |
|--------|------|----------------|
| GET | `/leituras` | Query: `idSensor?`, `limit?` (padrão 100) |
| POST | `/leituras` | `idSensor`, `valor?`, `valorJson?` |
| POST | `/leituras/chuva` | Ver abaixo |
| GET | `/leituras/chuva` | Query: `idSensor?`, `dataInicio?`, `dataFim?`, `limit?` (Ver abaixo) |
| POST | `/leituras/clima` | Ver abaixo |
| GET | `/leituras/clima` | Query: `idSensor?`, `dataInicio?`, `dataFim?`, `limit?` (Ver abaixo) |
| GET | `/leituras/:id` | — |
| PUT | `/leituras/:id` | `valor?`, `valorJson?` |
| DELETE | `/leituras/:id` | — |

### POST `/leituras/chuva`

```json
{
  "idSensor": 1,
  "mm": 2.5,
  "chovendo": true
}
```

Alternativas: `valor`, `raw`, `chovendo` (boolean).

### GET `/leituras/chuva`

Retorna o histórico formatado de chuva (campo `deltaV`, `chovendo`, etc.), ideal para gráficos de precipitação.

**Parâmetros de Query:**
- `idSensor` (opcional): Filtra por sensor específico.
- `dataInicio` (opcional): Data/hora inicial (formato ISO, ex: `2026-05-22T00:00:00Z`).
- `dataFim` (opcional): Data/hora final (formato ISO, ex: `2026-05-22T23:59:59Z`).
- `limit` (opcional, padrão 100): Limite de registros.

**Resposta Exemplo (JSON):**
```json
[
  {
    "idLeitura": 12,
    "idSensor": 1,
    "sensorNome": "Sensor de chuva principal",
    "valor": 1.2,
    "deltaV": 0.42,
    "status": "chuva",
    "chovendo": true,
    "dataHora": "2026-05-22T15:00:00.000Z"
  }
]
```

### POST `/leituras/clima`

```json
{
  "idSensor": 2,
  "humidity": 68.5,
  "temperature": 24.3
}
```

### GET `/leituras/clima`

Retorna o histórico formatado de clima (temperatura e umidade separadas), ideal para gráficos de temperatura/umidade.

**Parâmetros de Query:**
- `idSensor` (opcional): Filtra por sensor específico.
- `dataInicio` (opcional): Data/hora inicial (formato ISO, ex: `2026-05-22T00:00:00Z`).
- `dataFim` (opcional): Data/hora final (formato ISO, ex: `2026-05-22T23:59:59Z`).
- `limit` (opcional, padrão 100): Limite de registros.

**Resposta Exemplo (JSON):**
```json
[
  {
    "idLeitura": 13,
    "idSensor": 2,
    "sensorNome": "DHT22 - Clima Externo",
    "temperature": 23.5,
    "humidity": 68.0,
    "dataHora": "2026-05-22T15:05:00.000Z"
  }
]
```

---

## Atuadores — `/atuadores`

| Método | Rota | Body (JSON) |
|--------|------|-------------|
| GET | `/atuadores` | — |
| POST | `/atuadores` | `idDispositivo`, `mqttTopicoComando`, `nome?`, `estadoAtual?`, `localizacao?` |
| GET | `/atuadores/:id` | — |
| PUT | `/atuadores/:id` | `nome?`, `estadoAtual?`, `mqttTopicoComando?`, `localizacao?` |
| DELETE | `/atuadores/:id` | Soft delete |
| POST | `/atuadores/:id/acionar` | `acao`: `"ligar"` ou `"desligar"` — publica `1`/`0` no tópico de comando |

---

## Automações — `/automacoes`

| Método | Rota | Body (JSON) |
|--------|------|-------------|
| GET | `/automacoes` | Query: `idSensor?` |
| POST | `/automacoes` | `idSensor`, `condicoes?`, `acoes?`, `prioridade?`, `ativa?`, `condicao?`, `acao?` |
| GET | `/automacoes/:id` | — |
| PUT | `/automacoes/:id` | os mesmos campos, todos opcionais |
| DELETE | `/automacoes/:id` | Soft delete |

O motor (`AutomacaoEngineService`) só usa `condicoes` e `acoes`; `condicao`/`acao` são textos
descritivos. Sem as duas listas a automação nunca dispara. Enviar uma lista no `PUT` substitui a anterior.

```json
{
  "idSensor": 3,
  "prioridade": 1,
  "condicoes": [
    { "parametro": "estadoAtual", "operador": "in", "valor": "seco,muito_seco" }
  ],
  "acoes": [
    { "tipoAcao": "acionar_atuador", "parametros": { "idAtuador": 2, "acao": "ligar" } }
  ]
}
```

- `parametro`: `estadoAtual`, `valor` ou um campo do JSON da leitura (ex.: `pm25`, `humidity`).
- `operador`: `>`, `>=`, `<`, `<=`, `==`, `!=` ou `in` (lista separada por vírgula). Todas as condições precisam valer.
- A automação é avaliada nas leituras que chegam pelo MQTT (`jci/.../leituras` e tópicos legados; não em
  `sensor/data` nem no `POST /leituras`) e dispara quando o estado do sensor **muda** e as condições valem.
- O motor publica no tópico do atuador o mesmo `1`/`0` do acionamento manual, grava o comando em
  `comandos_atuadores` e atualiza o estado do atuador (só se o broker estiver conectado).
- Depois de reiniciar a API, a primeira leitura é comparada com o estado salvo do sensor.

---

## Alertas — `/alertas`

| Método | Rota | Body (JSON) |
|--------|------|-------------|
| GET | `/alertas` | Query: `idOrganizacao?` |
| POST | `/alertas` | `mensagem`, `nivel?` (`baixo`/`medio`/`alto`), `idOrganizacao?`, `idSensor?` |
| GET | `/alertas/:id` | — |
| PUT | `/alertas/:id` | `mensagem?`, `nivel?` |
| DELETE | `/alertas/:id` | Marca como resolvido (apaga para toda a organização) |

Cada alerta pertence a uma organização e só os usuários dela o veem (Notificações, Dashboard e sino):

- **Com `idSensor`:** o alerta vai para a organização do sensor (se `idOrganizacao` vier, precisa ser a mesma).
- **Sem sensor:** o desenvolvedor informa `idOrganizacao` (obrigatório). Os demais têm o alerta enviado à
  organização em que gerenciam alertas; se forem várias, informam qual.
- Alertas criados pelo `sensors:check-timeout` recebem a organização do sensor.

---

## Tipos — `/tipos-dispositivos` e `/tipos-sensores`

### Tipos de dispositivo

| Método | Rota | Body |
|--------|------|------|
| GET/POST | `/tipos-dispositivos` | POST: `{ "nome": "ESP32" }` |
| GET/PUT/DELETE | `/tipos-dispositivos/:id` | PUT: `{ "nome" }` |

### Tipos de sensor

| Método | Rota | Body |
|--------|------|------|
| GET/POST | `/tipos-sensores` | POST: `nome`, `unidade?`, `descricao?` |
| GET/PUT/DELETE | `/tipos-sensores/:id` | PUT: `nome?`, `unidade?`, `descricao?` |

---

## MQTT (não é rota HTTP)

Padrão atual (`<MAC>` é o `identificador` do dispositivo, no formato `AA:BB:CC:DD:EE:FF`):

| Tópico | Quem publica | Payload |
|--------|--------------|---------|
| `jci/<org>/<jardim>/<MAC>/leituras` | sensor | `{"solo":{"umidade":35,"estado":"umido","bruto":2210}}` |
| `jci/<org>/<jardim>/<MAC>/status` | ESP32 (LWT) | `online` / `offline` (retained) |
| `jci/<org>/<jardim>/<MAC>/atuadores/<nome>/set` | API | `1` liga, `0` desliga |
| `jci/<org>/<jardim>/<MAC>/atuadores/<nome>/status` | atuador | `1` / `0` (retained), atualiza o estado na tela |

O JSON de `…/leituras` tem **uma chave por sensor da placa** (`solo`, `clima`, `luz`, `ph`, `chuva`,
`nivel`, `ar`), escolhida pelo nome do tipo de sensor. Padrão completo: [PAYLOAD-SENSORES.md](PAYLOAD-SENSORES.md).

`<nome>` é o nome do atuador sem acento e com `_` ("Mini Bomba" → `mini_bomba`). Para ligar um
ESP32 recém-gravado ao cadastro: `node ace dispositivos:vincular-mac <id do dispositivo> <MAC>`
(grava o MAC, reescreve os tópicos e ativa as automações dos sensores daquela placa).
Firmwares e passo a passo: pasta `dispositivos/` (fora deste repositório).

Tópicos antigos ainda aceitos: `sensor_esp`, `sensor_clima`, `sensor/solo`, `sensor/data`,
`atuador/lampada`, `atuador/solenoide` (e os `/status` deles).

| Tópico antigo | Sensor | Payload ESP32 |
|--------|--------|----------------|
| `sensor_esp` | Chuva | `{ "status": "chuva", "deltaV": 0.42 }` |
| `sensor_clima` | Umidade + temperatura | `{ "humidity": 65, "temperature": 24.8 }` |

Configuração: `MQTT_BROKER_URL` (e usuário/senha) no `.env`; `MQTT_ENABLED=false` desliga.

**Checklist completo ESP → Broker → API:** [INTEGRACAO-ESP32-MQTT.md](INTEGRACAO-ESP32-MQTT.md)

---

## Códigos de resposta comuns

| Código | Significado |
|--------|-------------|
| 200 | OK |
| 201 | Criado |
| 204 | Sem conteúdo (delete) |
| 401 | Token ausente, inválido ou expirado (ou token errado no webhook) |
| 403 | Cargo sem permissão para a ação, ou usuário desativado no login |
| 404 | Recurso não encontrado |
| 422 | Validação falhou |
