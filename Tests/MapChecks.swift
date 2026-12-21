#if DEBUG
  import Cocoa
  import WebKit

  @MainActor extension Application {
    // Isolated preview of public layouts only. --check discards all booking commands.
    func verifyMaps() {
      guard let dir = ProcessInfo.processInfo.environment["CHECK_DIR"] else { exit(90) }
      Task { @MainActor in
        do {
          func js(_ code: String, _ fields: [String: Any] = [:]) async throws -> String {
            let result = try await web.callAsyncJavaScript(
              code, arguments: fields, in: nil, contentWorld: .page)
            return result as? String ?? ""
          }
          let tomorrow = !CommandLine.arguments.contains("--map-today")
          let batch = try await library.areas("35", tomorrow: tomorrow, floor: "37")
          guard let day = batch["date"] as? String,
            let areas = batch["sections"] as? [[String: Any]], areas.count >= 2
          else { exit(91) }
          _ = try await js(
            """
            const click=s=>document.querySelector(s).click();
            click('[data-a=nav][data-v=library]');
            click('[data-a=floors][data-v="35"]');
            window.receive('availability',JSON.stringify(batch));
            click('[data-a=floor][data-v="37"]');
            if(next)click('[data-a=seatDate][data-v=tomorrow]');
            window.receive('availability',JSON.stringify(batch));
            """, ["batch": batch, "next": tomorrow])
          publicBranch = "35"
          publicFloor = "37"
          publicSections = areas
          publicDate = day
          publicTime = Date()
          publicAreas = Set(areas.compactMap { $0["id"] as? String })
          var earlier = ""
          for (index, part) in areas.prefix(2).enumerated() {
            guard let section = part["id"] as? String else { exit(92) }
            let key = try await js(
              """
              document.querySelector('[data-a=area][data-v="'+section+'"]').click();
              return document.querySelector('#seatPlan').dataset.ticket
              """, ["section": section])
            seatNumbers(section, date: day, branch: "35", tomorrow: tomorrow, ticket: key)
            await planQuery?.value
            await publicQuery?.value
            for _ in 0..<30 {
              if try await js(
                "return document.querySelector('.mapCanvas img')?.naturalWidth>0?'ok':'wait'")
                == "ok"
              {
                break
              }
              try await Task.sleep(nanoseconds: 100_000_000)
            }
            let screen = try await js(
              """
              const q=s=>document.querySelector(s);
              if(!q('.mapCanvas img')) throw Error('missing map for '+section+' '+q('#seatPlan').innerText);
              if(earlier)window.receive('seatMap',JSON.stringify({section,date:day,ticket:earlier}));
              const marks=[...document.querySelectorAll('.mapSeat')];
              const seats=[...document.querySelectorAll('.mapSeat.free')];
              const list=[...document.querySelectorAll('.spotGrid button')];
              if(index===0&&marks.length!==50||index===1&&marks.length!==120)throw Error('map count');
              if(!marks.length||seats.length!==list.length||seats.some(b=>!list.find(n=>n.dataset.v===b.dataset.v)))throw Error('list mismatch');
              if(q('.mapSeat:not(.free)[data-a]'))throw Error('inactive seat actionable');
              if(q('#body').scrollWidth>q('#body').clientWidth+1)throw Error('map overflow');
              const node=marks[0],canvas=q('.mapCanvas');
              const ratio=()=> (node.getBoundingClientRect().left-canvas.getBoundingClientRect().left)/canvas.getBoundingClientRect().width;
              const x=ratio();
              q('[data-a=mapZoom][data-v="1"]').click();
              if(q('.mapView').scrollWidth<=q('.mapView').clientWidth||Math.abs(ratio()-x)>.002)throw Error('zoom drift');
              q('[data-a=mapZoom][data-v="0"]').click();
              q('[data-a=mapToggle]').click(); if(q('.mapCanvas'))throw Error('collapse');
              q('[data-a=mapToggle]').click();
              q('#seatPlan').previousElementSibling.scrollIntoView({block:'start'});
              return [q('.mapCanvas img').naturalWidth,marks.length,seats.length].join(' / ');
              """, ["section": section, "earlier": earlier, "day": day, "index": index])
            print("Plan, pixel width / positions / free", section, screen)
            let before = library.requests
            _ = try await library.seatPlan(section)
            guard before == library.requests else { exit(93) }
            try await Task.sleep(nanoseconds: 350_000_000)
            let image = try await web.takeSnapshot(configuration: nil)
            let rep = NSBitmapImageRep(data: image.tiffRepresentation!)!
            try rep.representation(using: .png, properties: [:])!.write(
              to: URL(fileURLWithPath: dir + "/map\(index).png"))
            let review = try await js(
              """
              const q=s=>document.querySelector(s);
              const pin=q('.mapSeat.free');
              if(!pin)return 'no available seat';
              pin.click();
              if(!q('#direct')?.innerText.includes(pin.dataset.v)||q('#direct').dataset.request)throw Error('review mismatch');
              q('[data-a=direct-back]').click();
              return 'verified review without sending';
              """)
            print(review)
            earlier = key
          }
          exit(0)
        } catch {
          print("Map error", error)
          exit(94)
        }
      }
    }
  }
#endif
