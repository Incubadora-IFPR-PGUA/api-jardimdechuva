# Padrão do JSON de leituras dos sensores

Referência única do que uma placa ESP32 publica para a API gravar leituras.
Código: `app/Utils/ChavesLeitura.ts` (qual chave é de qual sensor), `app/Services/MqttService.ts`
(`handleLeiturasPadronizadas`) e `app/Utils/SensorPayloadParser.ts` (interpretação de cada valor).

## Tópico

```
jci/<id organização>/<id jardim>/<MAC>/leituras
```

- `<MAC>` é o MAC da placa (`AA:BB:CC:DD:EE:FF`), o mesmo gravado no dispositivo por
  `node ace dispositivos:vincular-mac <id do dispositivo> <MAC>`.
- A API acha a placa pelo MAC e grava uma leitura para **cada sensor cadastrado nela** cuja chave vier
  no JSON. Chave que não corresponde a nenhum sensor da placa é ignorada.
- Publique em intervalos regulares (o `sensors:check-timeout` marca o sensor como atrasado/offline sem
  leituras). Status da placa vai em outro tópico: `…/<MAC>/status` com `online`/`offline` (LWT).

## Formato

**Um objeto JSON, com uma chave por sensor da placa.** Uma placa com dois sensores manda os dois na
mesma mensagem:

```json
{
  "solo": { "umidade": 35, "estado": "umido", "bruto": 2210 },
  "luz": 523
}
```

## Chaves

A chave de cada sensor vem do **nome do tipo de sensor** cadastrado (sem acento, sem diferenciar
maiúsculas). Se o tipo não for reconhecido, vale o nome do sensor. A primeira linha que casar vence.

| Chave | Tipo/nome do sensor que contém | Valor | Exemplo |
|---|---|---|---|
| `solo` | `solo` | objeto: `umidade` (%), `estado`, `bruto` (ADC) | `"solo": {"umidade": 35, "estado": "umido", "bruto": 2210}` |
| `clima` | `clima`, `dht…`, `temperatura` | objeto: `temperatura` (°C), `umidade` (%) | `"clima": {"temperatura": 24.8, "umidade": 65}` |
| `luz` | `luz`, `luminosidade`, `temt…`, `lux` | número (lux) | `"luz": 523` |
| `ph` | `ph`, `phmetro`, `ph4502c`… | número (pH) | `"ph": 6.8` |
| `chuva` | `chuva`, `pluviometro`, `fd…` | objeto: `status`, `deltaV` | `"chuva": {"status": "chuva", "deltaV": 0.42}` |
| `nivel` | `nivel` | número (%) | `"nivel": 72` |
| `ar` | `ar`, `particula(s)`, `pm2.5`, `pm10` | objeto: `pm25`, `pm10` (µg/m³) | `"ar": {"pm25": 12, "pm10": 20}` |

Detalhes de cada valor:

- **solo:** `estado` é `seco` (< 20%), `umido` (20–60%) ou `encharcado` (> 60%). É ele que dispara as
  automações (ex.: solo seco liga a mini bomba). Se não vier, a API calcula pela `umidade` com as mesmas
  faixas. `bruto` é opcional (leitura crua do ADC, para calibração).
- **clima:** também aceita `temperature`/`humidity` (nomes em inglês).
- **chuva:** `status` é o texto do estado (`chuva`, `seco`…) e vira o estado do sensor. `deltaV` é a
  variação de tensão medida. Um número simples (`"chuva": 1.2`) também é gravado, mas sem estado.
- **luz, ph, nivel:** número simples. Também aceitam objeto (`{"lux": 523}`, `{"ph": 6.8}`,
  `{"nivel": 72}` ou `{"valor": …}`).
- Números são números no JSON (`35`, não `"35"`); use ponto como separador decimal.

Exemplo de placa com vários sensores:

```json
{
  "clima": { "temperatura": 24.8, "umidade": 65 },
  "luz": 523,
  "ph": 6.8
}
```

## Ao cadastrar um sensor novo

1. O **tipo de sensor** precisa ter no nome uma das palavras da tabela (ex.: "Luminosidade",
   "Temperatura e Umidade", "pH"). Sem isso, a chave passa a ser o nome do sensor em minúsculas
   (ex.: sensor "Contador" → `"contador": 7`), o que é frágil: renomear o sensor quebra a leitura.
2. Não cadastre dois sensores da **mesma chave** na mesma placa: os dois leriam o mesmo valor.
3. Rode o `vincular-mac` da placa depois de cadastrar os sensores (ele grava o tópico `…/leituras`
   neles).

## Testar sem a placa

```bash
mosquitto_pub -h <broker> -p 8883 --insecure -u <usuario> -P <senha> \
  -t 'jci/1/2/A8:42:E3:A0:57:60/leituras' \
  -m '{"solo":{"umidade":35,"estado":"umido"}}'
```

Confira no log da API (`✅ [MQTT] Leitura salva para o sensor …`) e em `GET /api/v1/leituras?idSensor=<id>`.
Atenção: a leitura vai para o banco de produção e pode disparar automações (ligar a bomba).

## Tópicos antigos (compatibilidade)

Ainda aceitos, mas não use em firmware novo: `sensor_esp` (`{"status":"chuva","deltaV":0.42}`),
`sensor_clima` (`{"humidity":65,"temperature":24.8}`), `sensor/solo` e `sensor/data`. Neles o JSON vem
"solto", sem a chave por sensor, e o sensor é achado pelo `mqtt_topico_leitura` cadastrado.
