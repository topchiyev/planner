#!/usr/bin/env bash
# Run from a natively built Planner checkout. All services and credentials are disposable.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
origin=$PWD
w=$(mktemp -d)
mpid=
blocker=
proxy=
export COMPOSE_PROJECT_NAME=planner-full-$$ PLANKA_COMPOSE_FILE="$w/compose.yaml"
c=(docker compose -f "$PLANKA_COMPOSE_FILE")
cleanup() {
  if [[ -n "$blocker" ]]; then kill "$blocker" 2>/dev/null || true; fi
  if [[ -n "$proxy" ]]; then kill "$proxy" 2>/dev/null || true; fi
  if [[ -f "$w/bundle/server/.planner-lifecycle.lock" ]]; then
    local runner
    runner=$(<"$w/bundle/server/.planner-lifecycle.lock")
    kill -TERM "$runner" 2>/dev/null || true
    for i in {1..30}; do if ! kill -0 "$runner" 2>/dev/null; then break; fi; sleep 0.1; done
  fi
  if [[ -n "$mpid" ]]; then kill "$mpid" 2>/dev/null || true; wait "$mpid" 2>/dev/null || true; fi
  "${c[@]}" down -v >/dev/null 2>&1 || true
  rm -rf -- "$w"
}
trap cleanup EXIT
port() { node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'; }
source_port=$(port)
export PORT=$(port)
proxy_port=$(port)
export BASE_URL="http://127.0.0.1:$proxy_port/planner" SECRET_KEY=$(openssl rand -hex 32)
node -e 'const http=require("node:http"); http.createServer((req,res)=>{const next=http.request({hostname:"127.0.0.1",port:process.env.PORT,path:req.url.replace(/^\/planner\b/,""),method:req.method,headers:req.headers},(up)=>{res.writeHead(up.statusCode,up.headers);up.pipe(res)});next.on("error",()=>{res.writeHead(502);res.end()});req.pipe(next)}).listen(Number(process.argv[1]),"127.0.0.1")' "$proxy_port" & proxy=$!
export SOURCE_URL="http://127.0.0.1:$source_port"
export PLANKA_COMPOSE_PAUSE=1
printf '%s\n' 'services:' '  planka:' '    image: ghcr.io/plankanban/planka:2.3.1' '    environment:' '      DATABASE_URL: postgresql://postgres@postgres/planka' "      BASE_URL: $SOURCE_URL" "      SECRET_KEY: $(openssl rand -hex 32)" '    ports:' "      - 127.0.0.1:$source_port:1337" '    volumes:' '      - data:/app/data' '      - terms:/app/terms/custom' '    depends_on:' '      postgres:' '        condition: service_healthy' '  postgres:' '    image: postgres:17' '    environment:' '      POSTGRES_DB: planka' '      POSTGRES_HOST_AUTH_METHOD: trust' '    healthcheck:' '      test: [CMD-SHELL, pg_isready -h postgres -U postgres -d planka]' '      interval: 1s' '      retries: 20' 'volumes:' '  data:' '  terms:' > "$PLANKA_COMPOSE_FILE"
"${c[@]}" up -d
pgsql() { "${c[@]}" exec -T postgres psql -h postgres -U postgres -d planka -XAtq -v ON_ERROR_STOP=1 "$@"; }
for i in {1..30}; do if curl -fsS "$SOURCE_URL/api/bootstrap" >/dev/null 2>&1; then break; fi; sleep 1; done
curl -fsS "$SOURCE_URL/api/bootstrap" >/dev/null
password_fixture=$(node -e 'console.log(require("./server/node_modules/bcrypt").hashSync("migration-fixture-password",4))')
export TOTP_FIXTURE=$(node -e 'console.log(require("./server/node_modules/otplib").authenticator.generateSecret())')
printf '%s\n' \
  "INSERT INTO user_account (id,email,password,role,name,subscribe_to_own_cards,subscribe_to_card_when_commenting,turn_off_recent_card_highlighting,enable_favorites_by_default,default_editor_mode,default_home_view,default_projects_order,is_deactivated,is_totp_enabled,totp_secret,created_at) VALUES (1000000000000000231,'migration@example.invalid','$password_fixture','admin','Migration fixture',false,true,false,true,'wysiwyg','groupedProjects','byDefault',false,true,'$TOTP_FIXTURE',NOW());" \
  "INSERT INTO project (id,name,is_hidden) VALUES (1000000000000000232,'Fixture project',false);" \
  "INSERT INTO project_manager (id,project_id,user_id) VALUES (1000000000000000233,1000000000000000232,1000000000000000231);" \
  "UPDATE project SET owner_project_manager_id=1000000000000000233 WHERE id=1000000000000000232;" \
  "INSERT INTO board (id,project_id,position,name,default_view,default_card_type,limit_card_types_to_default_one,always_display_card_creator,expand_task_lists_by_default,display_card_ages,show_card_counter) VALUES (1000000000000000234,1000000000000000232,1,'Fixture board','kanban','story',false,false,false,false,false);" \
  "INSERT INTO board_membership (id,project_id,board_id,user_id,role,can_comment) VALUES (1000000000000000240,1000000000000000232,1000000000000000234,1000000000000000231,'viewer',false);" \
  "INSERT INTO list (id,board_id,type,position,name) VALUES (1000000000000000235,1000000000000000234,'active',1,'Fixture list');" \
  "INSERT INTO card (id,board_id,list_id,creator_user_id,type,position,name,comments_total,is_closed,is_due_completed) VALUES (1000000000000000236,1000000000000000234,1000000000000000235,1000000000000000231,'story',1,'Fixture card',0,false,false);" \
  "INSERT INTO uploaded_file (id,references_total,type,mime_type,size) VALUES ('fixture-media',1,'attachment','text/plain',12);" \
  "INSERT INTO attachment (id,card_id,creator_user_id,type,data,name) VALUES (1000000000000000237,1000000000000000236,1000000000000000231,'file','{\"uploadedFileId\":\"fixture-media\",\"filename\":\"fixture.txt\",\"size\":12}', 'fixture.txt');" \
  "INSERT INTO uploaded_file (id,references_total,type,mime_type,size) VALUES ('fixture-avatar',1,'userAvatar','image/png',6),('fixture-background',1,'backgroundImage','image/png',10);" \
  "UPDATE user_account SET avatar='{\"uploadedFileId\":\"fixture-avatar\",\"extension\":\"png\",\"size\":6}' WHERE id=1000000000000000231;" \
  "INSERT INTO background_image (id,project_id,uploaded_file_id,extension,size) VALUES (1000000000000000239,1000000000000000232,'fixture-background','png',10);" \
  "UPDATE project SET background_image_id=1000000000000000239,background_type='image' WHERE id=1000000000000000232;" \
  "UPDATE storage_usage SET total=28, attachments=12, user_avatars=6, background_images=10;" \
  "INSERT INTO notification_service (id,url,format) VALUES (1000000000000000238,'https://fixture.invalid','text');" \
  | pgsql
"${c[@]}" exec -T planka sh -c 'cd /app/data && mkdir -p private/attachments/fixture-media protected/user-avatars/fixture-avatar protected/background-images/fixture-background && printf "fixture file" > private/attachments/fixture-media/fixture.txt && printf avatar > protected/user-avatars/fixture-avatar/original.png && printf cover > protected/user-avatars/fixture-avatar/cover-180.png && printf background > protected/background-images/fixture-background/original.png && printf thumbnail > protected/background-images/fixture-background/outside-360.png'
"${c[@]}" exec -T -u 0 planka sh -c 'printf "Fixture terms" > /app/terms/custom/en-US.md'
checksum() { "${c[@]}" exec -T postgres pg_dump -h postgres -U postgres --data-only --no-owner --no-privileges planka | grep -v -E '^\\(un)?restrict' | shasum -a 256 | awk '{ print $1 }'; }
original=$(checksum)
started_at=$("${c[@]}" ps -q planka | xargs docker inspect --format "{{.State.StartedAt}}")
mkdir -p "$w/bundle" "$w/mongo"
mkdir -p "$w/bundle/server" "$w/bundle/client"
rsync -a --exclude=.env --exclude=node_modules/ --exclude=dist/ --exclude=.tmp/ --exclude=.planner-migration/ --exclude=.planner-lifecycle.lock --exclude=/data/ --exclude=/config/local.js --exclude=/terms/ server/ "$w/bundle/server/"
cp -R scripts "$w/bundle/scripts"
cp run.sh "$w/bundle/"
mkdir -p "$w/bundle/server/data"
touch "$w/bundle/server/data/.gitkeep"
ln -s "$origin/server/node_modules" "$w/bundle/server/node_modules"
ln -s "$origin/client/dist" "$w/bundle/client/dist"
mport=$(port)
platform=$(node -p 'process.platform + "-" + process.arch')
"$origin/dist/$platform/mongodb/bin/mongod" --dbpath "$w/mongo" --replSet fixture --bind_ip 127.0.0.1 --port "$mport" --setParameter enableTestCommands=1 >"$w/mongo.log" 2>&1 & mpid=$!
export MONGODB_URI="mongodb://127.0.0.1:$mport/planner_target?directConnection=true"
node -e 'const {MongoClient}=require("./server/node_modules/mongodb"); (async()=>{const c=new MongoClient(process.env.MONGODB_URI,{serverSelectionTimeoutMS:6000});try{await c.db("admin").command({replSetInitiate:{_id:"fixture",members:[{_id:0,host:`127.0.0.1:${process.argv[1]}`} ]}}); for(let i=0;i<80;i++){if((await c.db("admin").command({hello:1})).isWritablePrimary)return;await new Promise(r=>setTimeout(r,100));} throw Error("replica set did not become primary");}finally{await c.close()}})().catch(e=>{console.error(e);process.exitCode=1});' "$mport"
cd "$w/bundle"
node scripts/migrate-planka.mjs --preflight
"${c[@]}" exec -T planka mv /app/data/private/attachments/fixture-media/fixture.txt /tmp/planner-fixture-file
if missing=$(node scripts/migrate-planka.mjs --migrate --confirm-exclusive-source 2>&1); then exit 1; fi
[[ "$missing" == *'referenced Planka media file is missing'* ]]
if ./run.sh; then exit 1; fi
node scripts/migrate-planka.mjs --abort
"${c[@]}" exec -T planka mv /tmp/planner-fixture-file /app/data/private/attachments/fixture-media/fixture.txt
if warning=$(node scripts/migrate-planka.mjs --migrate --confirm-exclusive-source 2>&1); then exit 1; fi
[[ "$warning" == *'Formerly private Planka projects: 1.'*'All Planner administrators will have full project read access.'* ]]
[[ "$warning" != *'Fixture project'* && "$warning" != *'migration@example.invalid'* ]]
[[ "$warning" =~ --acknowledge-admin-access\ ([0-9a-f]{64}) ]]
approval=${BASH_REMATCH[1]}
if node scripts/migrate-planka.mjs --resume; then exit 1; fi
if node scripts/migrate-planka.mjs --resume --acknowledge-admin-access "$(printf '%064d' 0)"; then exit 1; fi
if node scripts/migrate-planka.mjs --start-only; then exit 1; fi
[[ $(jq -r .phase server/.planner-migration/state.json) == verified ]]
[[ $(checksum) == "$original" ]]
node -e 'const {MongoClient}=require("./server/node_modules/mongodb"); (async()=>{const c=new MongoClient(process.env.MONGODB_URI);try{require("node:assert/strict").deepEqual(await c.db().listCollections().toArray(),[]);await c.db("admin").command({configureFailPoint:"failCommand",mode:{times:1},data:{failCommands:["update"],errorCode:2}})}finally{await c.close()}})().catch(e=>{console.error(e);process.exitCode=1});'
if node scripts/migrate-planka.mjs --resume --acknowledge-admin-access "$approval"; then exit 1; fi
[[ $(jq -r .phase server/.planner-migration/state.json) == publishing ]]
if ./run.sh; then exit 1; fi
if init=$(node server/db/init.js 2>&1); then exit 1; fi
[[ "$init" == *'incomplete database import'* ]]
[[ $("${c[@]}" ps --status running --services planka) == planka ]]
node -e 'require("node:net").createServer((socket)=>socket.destroy()).listen(Number(process.env.PORT),"127.0.0.1",()=>console.log("ready"));' >"$w/blocker.log" & blocker=$!
for i in {1..30}; do [[ -s "$w/blocker.log" ]] && break; sleep 0.1; done
[[ -s "$w/blocker.log" ]]
if paused=$(node scripts/migrate-planka.mjs --resume 2>&1); then exit 1; fi
if [[ "$paused" != *'import is committed but an endpoint is not ready'* ]] || [[ $(jq -r .phase server/.planner-migration/state.json) != committed ]]; then
  printf '%s\n' "$paused" >&2
  exit 1
fi
run=$(jq -r .run server/.planner-migration/state.json)
kill "$blocker"; wait "$blocker" || true; blocker=
node scripts/migrate-planka.mjs --start-only
[[ $(jq -r .run server/.planner-migration/state.json) == "$run" ]]
[[ $(checksum) == "$original" ]]
[[ $("${c[@]}" ps -q planka | xargs docker inspect --format "{{.State.StartedAt}}") == "$started_at" ]]
[[ $(<server/.planner-migration/legacy-terms/en-US.md) == 'Fixture terms' ]]
jq -ne 'any(inputs; .[0] == "project" and .[1].id == "1000000000000000232" and .[1].owner_project_manager_id == "1000000000000000233")' server/.planner-migration/planka-snapshot.ndjson >/dev/null
node <<'NODE'
const assert = require('node:assert/strict');
const { MongoClient } = require('./server/node_modules/mongodb');
(async () => {
  const client = new MongoClient(process.env.MONGODB_URI);
  try {
    const db = client.db();
    const project_id = '1000000000000000232';
    const user_id = '1000000000000000231';
    const board_id = '1000000000000000234';
    const project = await db.collection('project').findOne({ _id: project_id });
    assert.equal(Object.hasOwn(project, 'owner_project_manager_id'), false);
    assert.equal(project.tabs_revision, 0);
    assert.ok(await db.collection('project_manager').findOne({ _id: '1000000000000000233', project_id, user_id }));
    assert.ok(await db.collection('board').findOne({ _id: board_id, project_id, navigation_rank: 65536 }));
    assert.ok(await db.collection('board_membership').findOne({ _id: '1000000000000000240', board_id, project_id, user_id, role: 'viewer' }));
  } finally {
    await client.close();
  }
})();
NODE
[[ $(curl -fsS "$BASE_URL/api/bootstrap" | jq -r '.item.termsLanguages | length') == 0 ]]
[[ $(<server/data/protected/user-avatars/fixture-avatar/original.png) == avatar ]]
[[ $(<server/data/protected/background-images/fixture-background/original.png) == background ]]
node -e 'const assert=require("node:assert/strict"); const fs=require("node:fs"); const {MongoClient}=require("./server/node_modules/mongodb"); const {authenticator}=require("./server/node_modules/otplib"); (async()=>{const c=new MongoClient(process.env.MONGODB_URI);try{const db=c.db(); const card=await db.collection("card").findOne({_id:"1000000000000000236"}); assert.equal(card.list_id,"1000000000000000235"); assert.ok(fs.readFileSync("server/.planner-migration/planka-snapshot.ndjson","utf8").includes("notification_service")); assert.ok(!(await db.listCollections().toArray()).some(({name})=>name==="notification_service")); assert.equal(fs.readFileSync("server/data/private/attachments/fixture-media/fixture.txt","utf8"),"fixture file"); const post=(route,body)=>fetch(process.env.BASE_URL+route,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}); const login=await post("/api/access-tokens",{emailOrUsername:"migration@example.invalid",password:"migration-fixture-password"}); assert.equal(login.status,403); const {pendingToken}=await login.json(); assert.ok(pendingToken); const verified=await post("/api/access-tokens/verify-totp",{pendingToken,code:authenticator.generate(process.env.TOTP_FIXTURE)}); assert.equal(verified.status,200); const token=(await verified.json()).item; assert.equal(typeof token,"string"); const file=await fetch(process.env.BASE_URL+"/attachments/1000000000000000237/download/fixture.txt",{headers:{cookie:`accessToken=unrelated-planka-session; plannerAccessToken=${token}`}}); assert.equal(await file.text(),"fixture file"); await db.collection("card").updateOne({_id:card._id},{$set:{name:"Planner only"}}); } finally{await c.close()}})().catch(e=>{console.error(e);process.exitCode=1});'
[[ $(pgsql -c 'SELECT name FROM card WHERE id=1000000000000000236') == 'Fixture card' ]]
[[ $(checksum) == "$original" ]]
if node scripts/migrate-planka.mjs --migrate --confirm-exclusive-source; then exit 1; fi
node scripts/migrate-planka.mjs --start-only
pgsql -c "UPDATE card SET name='Planka only' WHERE id=1000000000000000236"
node -e 'const {MongoClient}=require("./server/node_modules/mongodb"); (async()=>{const c=new MongoClient(process.env.MONGODB_URI);try{if(!(await c.db().collection("card").findOne({name:"Planner only"})))throw Error("source write changed Planner");}finally{await c.close()}})().catch(e=>{console.error(e);process.exitCode=1});'
runner=$(<server/.planner-lifecycle.lock)
kill -TERM "$runner"
for i in {1..30}; do [[ ! -f server/.planner-lifecycle.lock ]] && break; sleep 0.1; done
if repeated=$(node scripts/migrate-planka.mjs --migrate --confirm-exclusive-source 2>&1); then exit 1; fi
[[ "$repeated" == *'prior Planner migration guard exists'* ]]
printf '%s\n' 'Verified full migration, copied files and TOTP login, unchanged source, separate writes, interrupted-import recovery, startup-only recovery and rerun refusal.'
