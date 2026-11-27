# Celular de demonstração (WhatsApp) - Santa Casa de Porto Alegre

Página que simula o celular do paciente (Daniel Ribeiro) e mostra, em tempo real, as mensagens de WhatsApp que o agente de agendamento diz ter enviado. Ninguém responde nada: a tela só recebe e exibe.

## Estrutura

- `server.js`: API e envio em tempo real (SSE). Única dependência: express.
- `public/index.html`: tela do celular.
- `render.yaml`: configuração para o Render.

## Rodar local

```
npm install
API_KEY=minha-chave npm start
```

Abra http://localhost:3000 e envie uma mensagem (exemplos abaixo).

## Publicar no Render

1. Suba esta pasta em um repositório do GitHub.
2. No Render: New > Blueprint (usa o `render.yaml`) ou New > Web Service com build `npm install` e start `node server.js`.
3. Defina a variável `API_KEY` (o blueprint gera uma). Anote o valor: a tool precisa dele.
4. Abra a URL do serviço no navegador e deixe a tela visível durante a demo.

Observações:

- Na instância gratuita o serviço dorme após cerca de 15 minutos sem acesso, e a primeira chamada demora. Abra a página alguns minutos antes da demo ou use um ping em `/health` a cada 10 minutos.
- As mensagens ficam em memória. Reiniciar o serviço limpa a conversa.
- Há um único celular por serviço. Todas as telas abertas mostram as mesmas mensagens.

## API

| Método | Rota | Chave | Uso |
| --- | --- | --- | --- |
| POST | `/api/messages` | sim | Recebe os dados da tool e mostra a mensagem no celular |
| GET | `/api/messages` | não | Lista as mensagens atuais |
| DELETE | `/api/messages` | sim | Limpa a conversa (use entre uma demo e outra) |
| GET | `/api/events` | não | Fluxo em tempo real usado pela página |
| GET | `/health` | não | Verificação de saúde |

A chave vai no header `x-api-key` (ou `Authorization: Bearer <chave>`).

Para ter o botão "Limpar conversa" na página, abra com `?key=SUA_CHAVE` na URL.

## O que a tool precisa enviar

`POST /api/messages` com JSON:

| Campo | Obrigatório | Valores | Observação |
| --- | --- | --- | --- |
| `type` | sim | `scheduled`, `rescheduled`, `cancelled` | Define o texto da mensagem |
| `specialty` | sim | texto | Ex.: Dermatologia, Cardiologia, Exame de sangue |
| `date` | sim | `AAAA-MM-DD` | Também aceita `DD/MM/AAAA` |
| `time` | sim | `HH:MM` | Também aceita `10h` |
| `doctor` | não | texto | Ex.: Doutora Camila Reis. Omitir em exames |
| `unit` | não | texto | Padrão: Hospital Nora Teixeira |
| `kind` | não | `consulta`, `exame` | Padrão: consulta. Muda o texto de preparo |
| `previous_date` | não | `AAAA-MM-DD` | Só em `rescheduled`. Vai junto com `previous_time` |
| `previous_time` | não | `HH:MM` | Horário antigo que foi liberado |
| `patient_name` | não | texto | Padrão: Daniel Ribeiro. A mensagem usa o primeiro nome |
| `protocol` | não | texto | Se omitido, o serviço gera um, por exemplo SC-261222-4821 |
| `preparation` | não | texto | Se omitido, usa o texto padrão de consulta ou exame |

O serviço calcula o dia da semana, formata data e hora e monta o texto. Resposta de sucesso: `201 {"ok":true,"id":"...","protocol":"..."}`. Em erro: `400` com a lista de problemas, ou `401` sem chave.

O protocolo aparece só na tela. O agente nunca o fala.

### Exemplos das jornadas da demo

Dermatologia (novo agendamento):

```
curl -X POST $URL/api/messages -H "x-api-key: $API_KEY" -H "Content-Type: application/json" -d '{
  "type": "scheduled",
  "specialty": "Dermatologia",
  "doctor": "Doutora Camila Reis",
  "date": "2026-12-22",
  "time": "10:00",
  "unit": "Hospital Nora Teixeira"
}'
```

Cardiologia (reagendamento):

```
curl -X POST $URL/api/messages -H "x-api-key: $API_KEY" -H "Content-Type: application/json" -d '{
  "type": "rescheduled",
  "specialty": "Cardiologia",
  "doctor": "Doutora Beatriz Soares",
  "date": "2026-12-17",
  "time": "10:00",
  "unit": "Hospital Nora Teixeira",
  "previous_date": "2026-12-10",
  "previous_time": "09:00"
}'
```

Exame:

```
curl -X POST $URL/api/messages -H "x-api-key: $API_KEY" -H "Content-Type: application/json" -d '{
  "type": "scheduled",
  "kind": "exame",
  "specialty": "Exame de sangue",
  "date": "2026-12-23",
  "time": "08:00"
}'
```

Cancelamento:

```
curl -X POST $URL/api/messages -H "x-api-key: $API_KEY" -H "Content-Type: application/json" -d '{
  "type": "cancelled",
  "specialty": "Cardiologia",
  "doctor": "Doutora Beatriz Soares",
  "date": "2026-12-10",
  "time": "09:00"
}'
```

Limpar a conversa:

```
curl -X DELETE $URL/api/messages -H "x-api-key: $API_KEY"
```

## Ligação com o agente

Quando a tool for criada no OCP, o agente deve chamá-la depois de agendar ou reagendar, com os mesmos dados que ele acabou de falar na ligação (especialidade, médica, data, hora e unidade). As datas devem ir no formato `AAAA-MM-DD`. O prompt do agente precisa de uma atualização nesse momento, porque hoje ele diz que não tem ferramentas.
