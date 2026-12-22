package updater

// ServiceVersion is the version of the vision-updater script below. The
// script writes it to the "versao" file; an older one running in the stack
// shows in the panel as outdated (with this text to paste in its place).
const ServiceVersion = 2

// ServiceYAML is the vision-updater service of the stack, the same as in
// deploy/swarm/vision.yml (a test keeps both equal). The panel shows it to be
// pasted into the stack in Portainer.
//
// When the panel leaves the "request" file, it pulls the new web and API
// images from ghcr.io and restarts both services (docker service update waits
// until they are running). Then it cleans the Docker of what was left unused:
// stopped containers, images no container uses, anonymous volumes no container
// uses (only on Docker 23+, where "volume prune" never touches named volumes
// such as vision_data) and the build cache. Every 5 s it marks "alive".
const ServiceYAML = `  updater:
    image: docker:cli
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - vision_data:/data
    command:
      - sh
      - -c
      - |
        D=/data/updater
        mkdir -p $$D && chmod 777 $$D
        echo 2 > $$D/versao && chmod 666 $$D/versao
        estado() { echo "$$1 $$(date +%s) $$2" > $$D/state.tmp && mv $$D/state.tmp $$D/state && chmod 666 $$D/state; }
        servicos() { docker service ls --format '{{.Name}} {{.Image}}' | awk -v p="$$1" '$$2 ~ p {print $$1}'; }
        liberou() { awk '/reclaimed space|^Total:/ {print $$NF}' | tail -n 1; }
        limpar() {
          c=$$(docker container prune -f 2>/dev/null | liberou)
          i=$$(docker image prune -af 2>/dev/null | liberou)
          v=pulados
          api=$$(docker version -f '{{.Server.APIVersion}}' 2>/dev/null)
          maior=$${api%%.*}; menor=$${api#*.}
          if [ "$${maior:-0}" -gt 1 ] 2>/dev/null || { [ "$${maior:-0}" -eq 1 ] && [ "$${menor:-0}" -ge 42 ]; } 2>/dev/null; then
            v=$$(docker volume prune -f 2>/dev/null | liberou)
          fi
          b=$$(docker builder prune -af 2>/dev/null | liberou)
          echo "limpeza: imagens $${i:-0B}, contêineres $${c:-0B}, volumes $${v:-0B}, cache $${b:-0B}"
        }
        ( while true; do date +%s > $$D/alive; sleep 5; done ) &
        echo "$$(date) vision-updater 2 pronto"
        while true; do
          if [ -f $$D/request ]; then
            rm -f $$D/request
            lista="$$(servicos 'dhqdev/vision-web') $$(servicos 'dhqdev/vision-api')"
            if [ -z "$$(echo $$lista)" ]; then
              estado erro "não achei os serviços do Vision no Docker"
            else
              falhou=""
              for s in $$lista; do
                img=$$(docker service inspect -f '{{.Spec.TaskTemplate.ContainerSpec.Image}}' "$$s")
                img=$${img%%@*}
                echo "$$(date) atualizando $$s para $$img"
                estado atualizando "baixando $$img"
                docker pull "$$img" >/dev/null 2>&1 || true
                docker service update --quiet --with-registry-auth --image "$$img" --force "$$s" >/dev/null || falhou="$$falhou $$s"
              done
              estado atualizando "limpando o que ficou sem uso no Docker"
              limpo=$$(limpar)
              echo "$$(date) $$limpo"
              if [ -n "$$falhou" ]; then
                estado erro "o Docker não conseguiu atualizar:$$falhou (veja os logs do vision-updater) · $$limpo"
              else
                estado ok "web e API atualizados · $$limpo"
              fi
            fi
          fi
          sleep 5
        done
    deploy:
      mode: replicated
      replicas: 1
      placement:
        constraints:
          - node.role == manager # precisa do Docker do manager e do volume vision_data
      restart_policy:
        condition: any
        delay: 10s
      resources:
        limits:
          memory: 64M`
