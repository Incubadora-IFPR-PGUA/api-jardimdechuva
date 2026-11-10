---
sensor: NOME_DO_SENSOR
grandeza: GRANDEZA_MEDIDA
unidade: UNIDADE
status: planejado
---

# NOME_DO_SENSOR

## Identificação
- **Grandeza medida:** 
- **Unidade:** 
- **Interface:** analógica | I²C | SPI | 1-Wire
- **Foto:** `img/NOME.jpg`

## Especificações
| Parâmetro | Valor |
|-----------|-------|
| Faixa de medição | |
| Precisão | |
| Tensão de operação | |
| Consumo | |
| Interface | |

## Calibração
_Procedimento e fórmula, se aplicável. Caso contrário: "Não requer."_

## Proteção ambiental
_Encapsulamento / vedação para ambiente costeiro (maresia)._

## Status no projeto
- **Situação:** planejado | em teste | em produção
- **Leituras persistidas:** 
- **Notas:** 

## Referências
- Datasheet: 

<!-- interno:início -->
## Pinagem / ligação
| Pino sensor | Pino ESP32 | Observação |
|-------------|------------|------------|
| VCC | 3V3 | |
| GND | GND | |
| OUT/SIG | | |

## Firmware
- **Biblioteca:** 
- **Tópico MQTT:** `jci/<org>/<jardim>/<MAC>/leituras`
- **Payload publicado** (uma chave por sensor; ver [PAYLOAD-SENSORES.md](https://github.com/Incubadora-IFPR-PGUA/jardimdechuva-api/blob/main/docs/PAYLOAD-SENSORES.md)):
```json
{ "<chave>": 0 }
```
- **Cadastro:** palavra do nome do tipo de sensor que leva à chave (tabela do PAYLOAD-SENSORES.md).
<!-- interno:fim -->