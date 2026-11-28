import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import * as Location from 'expo-location';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '@/lib/supabase';
import { useTheme, type AppTheme } from '@/lib/theme';

// ─── types ───────────────────────────────────────────────────────────────────

type EventPin = {
  id: string;
  title: string;
  location: string;
  date: string;
  time: string;
  description: string;
  category: string;
  color: string;
  emoji: string;
  lat: number;
  lng: number;
  attendees: number;
  maxAttendees: number;
  createdBy: string | null;
};

type TabFilter = 'today' | 'week' | 'communities';

const MONTH_MAP: Record<string, number> = {
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
  Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
};

function parseEventDate(dateStr: string): Date | null {
  const parts = dateStr.trim().split(' ');
  if (parts.length !== 3) return null;
  const day = parseInt(parts[0], 10);
  const month = MONTH_MAP[parts[1]];
  const year = parseInt(parts[2], 10);
  if (isNaN(day) || month === undefined || isNaN(year)) return null;
  return new Date(year, month, day);
}

function isToday(dateStr: string): boolean {
  const d = parseEventDate(dateStr);
  if (!d) return false;
  const now = new Date();
  return d.getFullYear() === now.getFullYear()
    && d.getMonth() === now.getMonth()
    && d.getDate() === now.getDate();
}

function isThisWeek(dateStr: string): boolean {
  const d = parseEventDate(dateStr);
  if (!d) return false;
  const now = new Date();
  const dow = now.getDay(); // 0 = Sun
  const monday = new Date(now);
  monday.setDate(now.getDate() - (dow === 0 ? 6 : dow - 1));
  monday.setHours(0, 0, 0, 0);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);
  return d >= monday && d <= sunday;
}

const CATEGORY_EMOJI: Record<string, string> = {
  Basketball: '🏀',
  Football: '⚽',
  Gaming: '🎮',
  Jazz: '🎷',
  Volleyball: '🏐',
  Photography: '📷',
  Hiking: '🥾',
  Cooking: '🍳',
  Music: '🎵',
  Art: '🎨',
  Tennis: '🎾',
  Running: '🏃',
  Cycling: '🚴',
  Swimming: '🏊',
};

const CATEGORY_COLOR: Record<string, string> = {
  Basketball: '#FF6B6B',
  Football: '#4D96FF',
  Gaming: '#6BCB77',
  Jazz: '#FFD93D',
  Volleyball: '#FF922B',
  Photography: '#F472B6',
  Hiking: '#8CE99A',
  Cooking: '#FB923C',
  Music: '#DA77F2',
  Art: '#FFA94D',
  Tennis: '#A8E063',
  Running: '#F06595',
  Cycling: '#74C0FC',
  Swimming: '#38D9A9',
};

// ─── leaflet html ─────────────────────────────────────────────────────────────

function buildLeafletHTML(events: EventPin[], tileUrl: string, isDark: boolean): string {
  const eventsJson = JSON.stringify(
    events.map(({ id, emoji, color, lat, lng, title, attendees, maxAttendees }) => ({
      id,
      emoji,
      color,
      lat,
      lng,
      title,
      attendees,
      maxAttendees,
    }))
  );

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no"/>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
  <link rel="stylesheet" href="https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.css"/>
  <link rel="stylesheet" href="https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.Default.css"/>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script src="https://unpkg.com/leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js"></script>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body, #map { width: 100%; height: 100%; overflow: hidden; }
    .leaflet-control-attribution { font-size: 9px; }
    /* cluster rings use app blue */
    .marker-cluster-small,
    .marker-cluster-medium,
    .marker-cluster-large {
      background-color: rgba(2, 132, 199, 0.18) !important;
    }
    .marker-cluster-small div,
    .marker-cluster-medium div,
    .marker-cluster-large div {
      background-color: #0284C7 !important;
      color: white !important;
      font-weight: 700 !important;
      font-size: 13px !important;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var map = L.map('map', { zoomControl: false }).setView([49.0134, 8.4014], 13);

    L.tileLayer('${tileUrl}', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
      subdomains: 'abcd',
      maxZoom: 19
    }).addTo(map);

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    // ── cluster group ──
    var clusterGroup = L.markerClusterGroup({
      maxClusterRadius: 60,
      spiderfyOnMaxZoom: true,
      showCoverageOnHover: false,
      zoomToBoundsOnClick: true,
      iconCreateFunction: function(cluster) {
        var count = cluster.getChildCount();
        return L.divIcon({
          html: '<div style="'
            + 'width:46px;height:46px;border-radius:50%;'
            + 'background:#0284C7;'
            + 'display:flex;align-items:center;justify-content:center;'
            + 'color:white;font-size:15px;font-weight:700;'
            + 'box-shadow:0 3px 10px rgba(0,0,0,0.28);'
            + 'border:2.5px solid white;'
            + '">' + count + '</div>',
          className: '',
          iconSize: [46, 46],
          iconAnchor: [23, 23]
        });
      }
    });

    var allEvents = ${eventsJson};
    var markers = {};

    // ── custom marker: title above, emoji circle, tail, attendee counter ──
    function makeIcon(emoji, color, title, attendees, maxAttendees) {
      var label = title.length > 15 ? title.substring(0, 13) + '\u2026' : title;
      var html = [
        '<div style="display:flex;flex-direction:column;align-items:center;pointer-events:none;">',
          // event name label
          '<div style="',
            'background:${isDark ? 'rgba(30,30,30,0.92)' : 'rgba(255,255,255,0.96)'};',
            'border-radius:8px;',
            'padding:2px 8px;',
            'font-size:10px;font-weight:700;',
            'color:${isDark ? '#F1F5F9' : '#111827'};',
            'white-space:nowrap;',
            'box-shadow:0 1px 5px rgba(0,0,0,0.16);',
            'margin-bottom:3px;',
          '">',
            label,
          '</div>',
          // coloured circle
          '<div style="',
            'width:44px;height:44px;border-radius:50%;',
            'background:' + color + ';',
            'display:flex;align-items:center;justify-content:center;',
            'font-size:22px;',
            'box-shadow:0 3px 8px rgba(0,0,0,0.32);',
            'border:2.5px solid white;',
          '">',
            emoji,
          '</div>',
          // downward tail
          '<div style="',
            'width:0;height:0;',
            'border-left:7px solid transparent;',
            'border-right:7px solid transparent;',
            'border-top:9px solid ' + color + ';',
            'margin-top:-1px;',
          '"></div>',
          // attendee counter pill
          '<div style="',
            'background:rgba(17,24,39,0.75);',
            'border-radius:10px;',
            'padding:2px 7px;',
            'font-size:9px;font-weight:700;',
            'color:white;',
            'margin-top:2px;',
            'white-space:nowrap;',
          '">',
            attendees + '/' + maxAttendees,
          '</div>',
        '</div>'
      ].join('');

      return L.divIcon({
        html: html,
        className: '',
        // iconSize covers title(~20px) + circle(44px) + tail(9px) + counter(~18px) wide enough for label
        iconSize: [130, 96],
        // anchor at tip of tail: title(20) + gap(3) + circle(44) + tail(8) = 75 from top; center x = 65
        iconAnchor: [65, 75],
        popupAnchor: [0, -75]
      });
    }

    allEvents.forEach(function(ev) {
      var marker = L.marker([ev.lat, ev.lng], {
        icon: makeIcon(ev.emoji, ev.color, ev.title, ev.attendees, ev.maxAttendees)
      });
      marker.on('click', function(e) {
        L.DomEvent.stopPropagation(e);
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'markerTap', id: ev.id }));
      });
      clusterGroup.addLayer(marker);
      markers[ev.id] = marker;
    });

    map.addLayer(clusterGroup);

    // close detail panel when tapping map background
    map.on('click', function() {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'mapTap' }));
    });

    function handleMessage(raw) {
      try {
        var msg = JSON.parse(raw);

        if (msg.type === 'filter') {
          // rebuild cluster with only the visible event ids
          clusterGroup.clearLayers();
          msg.ids.forEach(function(id) {
            if (markers[id]) clusterGroup.addLayer(markers[id]);
          });
        }

        if (msg.type === 'panTo') {
          map.setView([msg.lat, msg.lng], msg.zoom || 15);
        }
      } catch(e) {}
    }

    document.addEventListener('message', function(e) { handleMessage(e.data); });
    window.addEventListener('message', function(e) { handleMessage(e.data); });
  </script>
</body>
</html>`;
}

// ─── component ───────────────────────────────────────────────────────────────

export default function MapScreen() {
  const router = useRouter();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const webViewRef = useRef<WebView>(null);
  // measured height of the bottom controls, used to lift Leaflet's attribution/zoom above them
  const [controlsHeight, setControlsHeight] = useState(0);

  const [events, setEvents] = useState<EventPin[]>([]);
  const [eventsLoaded, setEventsLoaded] = useState(false);
  const [activeFilter, setActiveFilter] = useState<TabFilter>('today');
  const [myCommunityCategories, setMyCommunityCategories] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [listView, setListView] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<EventPin | null>(null);
  const [cardAnim] = useState(new Animated.Value(0));
  const [joinedEventIds, setJoinedEventIds] = useState<Set<string>>(new Set());
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [joiningId, setJoiningId] = useState<string | null>(null);

  // tracks which event IDs are already rendered as Leaflet markers
  const leafletEventIdsRef = useRef<Set<string>>(new Set());
  const isInitialFocus = useRef(true);

  const styles = useMemo(() => makeStyles(t), [t.isDark]);

  // ── shared fetch + process logic ──
  async function fetchEvents(isRefresh = false) {
    const [eventsRes, attendeesRes, { data: { session } }] = await Promise.all([
      supabase.from('events').select('*'),
      supabase.from('event_attendees').select('event_id, user_id'),
      supabase.auth.getSession(),
    ]);

    const countMap: Record<string, number> = {};
    const userJoined = new Set<string>();

    if (attendeesRes.data) {
      for (const row of attendeesRes.data) {
        const eid = String(row.event_id);
        countMap[eid] = (countMap[eid] ?? 0) + 1;
        if (session && row.user_id === session.user.id) {
          userJoined.add(eid);
        }
      }
    }

    setJoinedEventIds(userJoined);
    if (session) {
      setCurrentUserId(session.user.id);
      const { data: memberComms } = await supabase
        .from('community_members')
        .select('communities(interests(name))')
        .eq('user_id', session.user.id);
      const cats = (memberComms ?? [])
        .map((r: any) => r.communities?.interests?.name as string | undefined)
        .filter((n): n is string => Boolean(n));
      setMyCommunityCategories(cats);
    }

    if (eventsRes.data) {
      const processed: EventPin[] = eventsRes.data.map((row) => {
        const category: string = row.category ?? 'Other';
        const eid = String(row.id);
        return {
          id: eid,
          title: row.title,
          location: row.location,
          date: row.date,
          time: row.time,
          description: row.description ?? '',
          category,
          color: CATEGORY_COLOR[category] ?? '#0284C7',
          emoji: CATEGORY_EMOJI[category] ?? '📍',
          lat: row.latitude,
          lng: row.longitude,
          attendees: countMap[eid] ?? 0,
          maxAttendees: row.max_attendees ?? 20,
          createdBy: row.created_by ?? null,
        };
      });

      if (isRefresh) {
        // inject only events that aren't already on the map
        for (const ev of processed) {
          if (!leafletEventIdsRef.current.has(ev.id)) {
            injectAddMarker(ev);
            leafletEventIdsRef.current.add(ev.id);
          }
        }
      } else {
        leafletEventIdsRef.current = new Set(processed.map((e) => e.id));
      }

      setEvents(processed);
    }

    if (!isRefresh) setEventsLoaded(true);
  }

  // ── initial load ──
  useEffect(() => { fetchEvents(false); }, []);

  // ── refresh when returning from create-event (or any push screen) ──
  useFocusEffect(
    useCallback(() => {
      if (isInitialFocus.current) {
        isInitialFocus.current = false;
        return;
      }
      fetchEvents(true);
    }, [])
  );

  // ── leaflet html — rebuilt once events are fetched or theme changes ──
  const leafletHtml = useMemo(
    () => buildLeafletHTML(events, t.tileUrl, t.isDark),
    [eventsLoaded, t.isDark],
  );

  // ── visible events (used both for map filter and list view) ──
  const visibleEvents = events.filter((e) => {
    let matchFilter: boolean;
    if (activeFilter === 'today') {
      matchFilter = isToday(e.date);
    } else if (activeFilter === 'week') {
      matchFilter = isThisWeek(e.date);
    } else {
      matchFilter = myCommunityCategories.length > 0
        ? myCommunityCategories.includes(e.category)
        : false;
    }
    const matchSearch =
      search.trim() === '' ||
      e.title.toLowerCase().includes(search.toLowerCase()) ||
      e.location.toLowerCase().includes(search.toLowerCase());
    return matchFilter && matchSearch;
  });

  // keep map markers in sync whenever filter/search changes
  useEffect(() => {
    const ids = visibleEvents.map((e) => e.id);
    webViewRef.current?.injectJavaScript(
      `handleMessage(${JSON.stringify(JSON.stringify({ type: 'filter', ids }))});true;`
    );
  }, [activeFilter, search, myCommunityCategories]);

  // keep Leaflet's bottom controls (attribution + zoom) clear of the RN controls overlay
  function applyMapBottomInset() {
    webViewRef.current?.injectJavaScript(
      `document.querySelectorAll('.leaflet-bottom').forEach(function (el) { el.style.bottom = '${controlsHeight}px'; });true;`
    );
  }

  useEffect(() => {
    applyMapBottomInset();
  }, [controlsHeight]);

  // ── pan helper ──
  function panMapTo(lat: number, lng: number, zoom = 15) {
    webViewRef.current?.injectJavaScript(
      `handleMessage(${JSON.stringify(JSON.stringify({ type: 'panTo', lat, lng, zoom }))});true;`
    );
  }

  // ── leaflet marker helpers ──
  function injectAddMarker(ev: EventPin) {
    const data = JSON.stringify({
      id: ev.id, emoji: ev.emoji, color: ev.color,
      lat: ev.lat, lng: ev.lng, title: ev.title,
      attendees: ev.attendees, maxAttendees: ev.maxAttendees,
    });
    webViewRef.current?.injectJavaScript(`
      (function() {
        var ev = ${data};
        if (!markers[ev.id]) {
          var m = L.marker([ev.lat, ev.lng], {
            icon: makeIcon(ev.emoji, ev.color, ev.title, ev.attendees, ev.maxAttendees)
          });
          m.on('click', function(e) {
            L.DomEvent.stopPropagation(e);
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'markerTap', id: ev.id }));
          });
          clusterGroup.addLayer(m);
          markers[ev.id] = m;
        }
      })();
      true;
    `);
  }

  function injectRemoveMarker(eventId: string) {
    webViewRef.current?.injectJavaScript(`
      if (markers["${eventId}"]) {
        clusterGroup.removeLayer(markers["${eventId}"]);
        delete markers["${eventId}"];
      }
      true;
    `);
  }

  // ── geocode address on search submit ──
  async function geocodeAddress(query: string) {
    if (!query.trim()) return;
    try {
      const url =
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`;
      const res = await fetch(url, { headers: { 'User-Agent': 'CommunityApp/1.0' } });
      const data = await res.json();
      if (data && data.length > 0) {
        panMapTo(parseFloat(data[0].lat), parseFloat(data[0].lon), 14);
        if (listView) setListView(false);
      }
    } catch (_) {
      // silently ignore network errors
    }
  }

  async function locateMe() {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return;
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    panMapTo(pos.coords.latitude, pos.coords.longitude, 15);
    if (listView) setListView(false);
  }

  // ── card animation ──
  function openCard(event: EventPin) {
    setSelectedEvent(event);
    Animated.spring(cardAnim, {
      toValue: 1,
      useNativeDriver: true,
      tension: 65,
      friction: 11,
    }).start();
  }

  function closeCard() {
    Animated.timing(cardAnim, {
      toValue: 0,
      duration: 200,
      useNativeDriver: true,
    }).start(() => setSelectedEvent(null));
  }

  const handleMessage = useCallback((e: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(e.nativeEvent.data);
      if (msg.type === 'markerTap') {
        const found = events.find((ev) => ev.id === msg.id);
        if (found) openCard(found);
      }
      if (msg.type === 'mapTap') {
        closeCard();
      }
    } catch {}
  }, [events]);

  async function handleLogout() {
    await supabase.auth.signOut();
    router.replace('/');
  }

  async function handleJoinEvent() {
    if (!selectedEvent) return;

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      console.log('[JoinEvent] No session — redirecting to profile-create');
      router.push('/profile-create');
      return;
    }

    const eventId = selectedEvent.id;
    const userId = session.user.id;
    const isJoined = joinedEventIds.has(eventId);

    console.log('[JoinEvent] tap —', { userId, eventId, action: isJoined ? 'leave' : 'join' });

    setJoiningId(eventId);
    try {
      if (isJoined) {
        const { error } = await supabase
          .from('event_attendees')
          .delete()
          .eq('event_id', eventId)
          .eq('user_id', userId);

        console.log('[JoinEvent] leave result —', { error });

        if (!error) {
          const next = new Set(joinedEventIds);
          next.delete(eventId);
          setJoinedEventIds(next);
          const update = (e: EventPin) =>
            e.id === eventId ? { ...e, attendees: Math.max(0, e.attendees - 1) } : e;
          setEvents((prev) => prev.map(update));
          setSelectedEvent((prev) => (prev?.id === eventId ? update(prev) : prev));
        }
      } else {
        const { error } = await supabase
          .from('event_attendees')
          .upsert({ event_id: eventId, user_id: userId }, { onConflict: 'event_id,user_id' });

        console.log('[JoinEvent] join result —', { error });

        if (!error) {
          const next = new Set(joinedEventIds);
          next.add(eventId);
          setJoinedEventIds(next);
          const update = (e: EventPin) =>
            e.id === eventId ? { ...e, attendees: e.attendees + 1 } : e;
          setEvents((prev) => prev.map(update));
          setSelectedEvent((prev) => (prev?.id === eventId ? update(prev) : prev));
        }
      }
    } finally {
      setJoiningId(null);
    }
  }

  async function handleDeleteEvent() {
    if (!selectedEvent) return;
    const { error } = await supabase
      .from('events')
      .delete()
      .eq('id', selectedEvent.id);
    if (error) {
      console.log('[DeleteEvent] error —', error);
      return;
    }
    injectRemoveMarker(selectedEvent.id);
    leafletEventIdsRef.current.delete(selectedEvent.id);
    setEvents((prev) => prev.filter((e) => e.id !== selectedEvent.id));
    closeCard();
  }

  const cardTranslateY = cardAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [400, 0],
  });

  const attendeePct = selectedEvent
    ? Math.min(selectedEvent.attendees / selectedEvent.maxAttendees, 1)
    : 0;

  const isJoined = selectedEvent ? joinedEventIds.has(selectedEvent.id) : false;
  const isJoining = selectedEvent?.id === joiningId;

  return (
    <View style={styles.container}>
      <StatusBar style={t.isDark ? 'light' : 'dark'} />

      {/* ── leaflet map (hidden in list view to preserve state) ── */}
      <WebView
        key={`${eventsLoaded ? 'ready' : 'init'}-${t.isDark ? 'dark' : 'light'}`}
        ref={webViewRef}
        style={[StyleSheet.absoluteFillObject, listView && { display: 'none' }]}
        source={{ html: leafletHtml, baseUrl: 'https://unpkg.com' }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        onMessage={handleMessage}
        onLoadEnd={applyMapBottomInset}
        scrollEnabled={false}
        bounces={false}
      />

      {/* ── list view ── */}
      {listView && (
        <View style={[StyleSheet.absoluteFillObject, styles.listContainer]}>
          <ScrollView
            contentContainerStyle={[
              styles.listContent,
              { paddingTop: insets.top + 16, paddingBottom: controlsHeight + 16 },
            ]}
            keyboardShouldPersistTaps="handled"
          >
            {visibleEvents.length === 0 ? (
              <View style={styles.listEmpty}>
                {activeFilter === 'today' ? (
                  <>
                    <Text style={styles.listEmptyEmoji}>📭</Text>
                    <Text style={styles.listEmptyTitle}>No events today</Text>
                    {currentUserId && (
                      <TouchableOpacity
                        style={styles.listCreateBtn}
                        onPress={() => router.push('/create-event')}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.listCreateBtnText}>Create an event</Text>
                      </TouchableOpacity>
                    )}
                  </>
                ) : activeFilter === 'communities' && myCommunityCategories.length === 0 ? (
                  <Text style={styles.listEmptyText}>Join communities to see their events here.</Text>
                ) : (
                  <Text style={styles.listEmptyText}>No events match your filter.</Text>
                )}
              </View>
            ) : (
              visibleEvents.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={styles.listItem}
                  onPress={() => openCard(item)}
                  activeOpacity={0.72}
                >
                  <View style={[styles.listItemIcon, { backgroundColor: item.color + '22' }]}>
                    <Text style={styles.listItemEmoji}>{item.emoji}</Text>
                  </View>
                  <View style={styles.listItemInfo}>
                    <Text style={styles.listItemTitle}>{item.title}</Text>
                    <Text style={styles.listItemSub}>{item.category}  ·  {item.date}</Text>
                  </View>
                  <View style={styles.listItemRight}>
                    <Text style={[styles.listItemCount, { color: item.color }]}>
                      {item.attendees}/{item.maxAttendees}
                    </Text>
                    <Text style={styles.listItemGoing}>going</Text>
                  </View>
                </TouchableOpacity>
              ))
            )}
          </ScrollView>
        </View>
      )}

      {/* ── search + filter controls, pinned to the bottom within thumb reach ── */}
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        // the controls already pad for the home indicator, so don't add that space again above the keyboard
        keyboardVerticalOffset={-insets.bottom}
        pointerEvents="box-none"
      >
      <View
        style={[styles.overlayInner, { paddingBottom: insets.bottom + 12 }]}
        pointerEvents="box-none"
        onLayout={(e) => setControlsHeight(e.nativeEvent.layout.height)}
      >
        <View style={styles.tabRow} pointerEvents="auto">
          {([
            { key: 'today',       label: 'Today',          icon: '📅' },
            { key: 'week',        label: 'This week',      icon: '📅' },
            { key: 'communities', label: 'My communities', icon: '👥' },
          ] as { key: TabFilter; label: string; icon: string }[]).map(({ key, label, icon }) => {
            const active = activeFilter === key;
            return (
              <TouchableOpacity
                key={key}
                style={[styles.tab, active && styles.tabActive]}
                onPress={() => setActiveFilter(key)}
                activeOpacity={0.75}
              >
                <Text style={styles.tabIcon}>{icon}</Text>
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.searchRow} pointerEvents="auto">
          {/* create event */}
          <TouchableOpacity
            style={[styles.iconBtn, styles.createBtn]}
            onPress={() => router.push('/create-event')}
            activeOpacity={0.85}
          >
            <Text style={styles.createBtnText}>+</Text>
          </TouchableOpacity>

          <View style={styles.searchBar}>
            <Text style={styles.searchIcon}>🔍</Text>
            <TextInput
              style={styles.searchInput}
              placeholder="Search events or type an address…"
              placeholderTextColor="#9CA3AF"
              value={search}
              onChangeText={setSearch}
              returnKeyType="search"
              onSubmitEditing={() => geocodeAddress(search)}
            />
            {search.length > 0 && (
              <TouchableOpacity onPress={() => setSearch('')}>
                <Text style={styles.clearIcon}>✕</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* list / map toggle */}
          <TouchableOpacity
            style={[styles.iconBtn, listView && styles.iconBtnActive]}
            onPress={() => setListView((v) => !v)}
            activeOpacity={0.8}
          >
            <Text style={styles.iconBtnText}>{listView ? '🗺️' : '☰'}</Text>
          </TouchableOpacity>

          {/* theme toggle */}
          <TouchableOpacity style={styles.iconBtn} onPress={t.toggle} activeOpacity={0.8}>
            <Text style={styles.iconBtnText}>{t.isDark ? '☀️' : '🌙'}</Text>
          </TouchableOpacity>

          {/* locate me */}
          <TouchableOpacity style={styles.iconBtn} onPress={locateMe} activeOpacity={0.8}>
            <Text style={styles.iconBtnText}>📍</Text>
          </TouchableOpacity>

          {/* temp: logout */}
          <TouchableOpacity style={[styles.iconBtn, styles.logoutBtn]} onPress={handleLogout} activeOpacity={0.8}>
            <Text style={styles.iconBtnText}>🚪</Text>
          </TouchableOpacity>
        </View>
      </View>
      </KeyboardAvoidingView>

      {/* ── "No events today" overlay on the map ── */}
      {!listView && activeFilter === 'today' && eventsLoaded && visibleEvents.length === 0 && (
        <View style={styles.emptyOverlay} pointerEvents="box-none">
          <View style={styles.emptyCard} pointerEvents="auto">
            <Text style={styles.emptyEmoji}>📭</Text>
            <Text style={styles.emptyTitle}>No events today</Text>
            {currentUserId && (
              <TouchableOpacity
                style={styles.emptyCreateBtn}
                onPress={() => router.push('/create-event')}
                activeOpacity={0.85}
              >
                <Text style={styles.emptyCreateBtnText}>Create an event</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}

      {/* ── event detail bottom panel ── */}
      {selectedEvent && (
        <Animated.View style={[styles.card, { transform: [{ translateY: cardTranslateY }] }]}>
          <View style={styles.cardHandle} />

          <View style={styles.cardHeader}>
            <View style={[styles.cardBadge, { backgroundColor: selectedEvent.color + '22' }]}>
              <Text style={styles.cardBadgeEmoji}>{selectedEvent.emoji}</Text>
              <Text style={[styles.cardBadgeText, { color: selectedEvent.color }]}>
                {selectedEvent.category}
              </Text>
            </View>
            <TouchableOpacity onPress={closeCard} style={styles.cardClose}>
              <Text style={styles.cardCloseText}>✕</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.cardTitle}>{selectedEvent.title}</Text>
          <Text style={styles.cardLocation}>📍 {selectedEvent.location}</Text>

          <View style={styles.cardMeta}>
            <Text style={styles.cardMetaText}>📅 {selectedEvent.date}</Text>
            <Text style={styles.cardMetaDot}>·</Text>
            <Text style={styles.cardMetaText}>🕐 {selectedEvent.time}</Text>
          </View>

          <Text style={styles.cardDescription}>{selectedEvent.description}</Text>

          {/* attendee capacity bar */}
          <View style={styles.attendeeRow}>
            <Text style={styles.attendeeLabel}>
              👥 {selectedEvent.attendees} / {selectedEvent.maxAttendees} attending
            </Text>
            <Text style={[styles.attendeePct, { color: selectedEvent.color }]}>
              {Math.round(attendeePct * 100)}%
            </Text>
          </View>
          <View style={styles.attendeeTrack}>
            <View
              style={[
                styles.attendeeFill,
                { width: `${Math.round(attendeePct * 100)}%` as any, backgroundColor: selectedEvent.color },
              ]}
            />
          </View>

          <TouchableOpacity
            style={[
              styles.cardButton,
              isJoined ? styles.cardButtonLeave : { backgroundColor: selectedEvent.color },
            ]}
            onPress={handleJoinEvent}
            activeOpacity={0.85}
            disabled={isJoining}
          >
            <Text style={styles.cardButtonText}>
              {isJoining ? '…' : isJoined ? 'Leave Event' : 'Join Event'}
            </Text>
          </TouchableOpacity>

          {currentUserId && selectedEvent.createdBy === currentUserId && (
            <TouchableOpacity
              style={styles.cardButtonDelete}
              onPress={handleDeleteEvent}
              activeOpacity={0.85}
            >
              <Text style={styles.cardButtonText}>Delete Event</Text>
            </TouchableOpacity>
          )}
        </Animated.View>
      )}
    </View>
  );
}

// ─── styles ──────────────────────────────────────────────────────────────────

function makeStyles(t: AppTheme) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: t.bg,
    },
    /* ── list view ── */
    listContainer: {
      backgroundColor: t.bg,
    },
    listContent: {
      paddingHorizontal: 16,
      gap: 10,
    },
    listEmpty: {
      paddingTop: 40,
      alignItems: 'center',
      gap: 10,
    },
    listEmptyEmoji: {
      fontSize: 36,
    },
    listEmptyTitle: {
      fontSize: 16,
      fontWeight: '700',
      color: t.text,
    },
    listEmptyText: {
      fontSize: 14,
      color: t.textMuted,
      textAlign: 'center',
      paddingHorizontal: 16,
    },
    listCreateBtn: {
      marginTop: 4,
      backgroundColor: '#0284C7',
      paddingVertical: 11,
      paddingHorizontal: 24,
      borderRadius: 50,
    },
    listCreateBtnText: {
      fontSize: 14,
      fontWeight: '700',
      color: '#FFFFFF',
    },
    listItem: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: t.surface,
      borderRadius: 16,
      padding: 14,
      gap: 12,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: t.isDark ? 0.3 : 0.07,
      shadowRadius: 6,
      elevation: 2,
    },
    listItemIcon: {
      width: 46,
      height: 46,
      borderRadius: 13,
      alignItems: 'center',
      justifyContent: 'center',
    },
    listItemEmoji: { fontSize: 24 },
    listItemInfo: { flex: 1, gap: 3 },
    listItemTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: t.text,
    },
    listItemSub: {
      fontSize: 12,
      color: t.textMuted,
      fontWeight: '500',
    },
    listItemRight: { alignItems: 'flex-end', gap: 2 },
    listItemCount: {
      fontSize: 13,
      fontWeight: '800',
    },
    listItemGoing: {
      fontSize: 10,
      color: t.textMuted,
      fontWeight: '600',
    },
    /* ── overlay ── */
    overlay: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
    },
    overlayInner: {
      paddingHorizontal: 16,
      gap: 10,
    },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    searchBar: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: t.surface,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 11,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: t.isDark ? 0.3 : 0.1,
      shadowRadius: 8,
      elevation: 4,
      gap: 8,
    },
    searchIcon: { fontSize: 16 },
    searchInput: {
      flex: 1,
      fontSize: 15,
      color: t.text,
      padding: 0,
    },
    clearIcon: {
      fontSize: 13,
      color: t.textMuted,
      fontWeight: '600',
    },
    iconBtn: {
      width: 44,
      height: 44,
      borderRadius: 14,
      backgroundColor: t.surface,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: t.isDark ? 0.3 : 0.1,
      shadowRadius: 8,
      elevation: 4,
    },
    iconBtnActive: {
      backgroundColor: '#0284C7',
    },
    logoutBtn: {
      backgroundColor: t.isDark ? '#3B0A0A' : '#FEE2E2',
    },
    iconBtnText: { fontSize: 18 },
    tabRow: {
      flexDirection: 'row',
      gap: 7,
    },
    tab: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      backgroundColor: t.surface,
      borderRadius: 50,
      paddingVertical: 9,
      paddingHorizontal: 6,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: t.isDark ? 0.3 : 0.08,
      shadowRadius: 4,
      elevation: 2,
    },
    tabActive: {
      backgroundColor: '#0284C7',
    },
    tabIcon: {
      fontSize: 12,
    },
    tabText: {
      fontSize: 11,
      fontWeight: '700',
      color: t.text,
    },
    tabTextActive: {
      color: '#FFFFFF',
    },
    /* ── no events today overlay ── */
    emptyOverlay: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 32,
    },
    emptyCard: {
      backgroundColor: t.surface,
      borderRadius: 24,
      padding: 32,
      alignItems: 'center',
      gap: 8,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: t.isDark ? 0.4 : 0.1,
      shadowRadius: 16,
      elevation: 8,
      width: '100%',
    },
    emptyEmoji: {
      fontSize: 40,
      marginBottom: 4,
    },
    emptyTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: t.text,
    },
    emptyCreateBtn: {
      marginTop: 8,
      backgroundColor: '#0284C7',
      paddingVertical: 12,
      paddingHorizontal: 28,
      borderRadius: 50,
    },
    emptyCreateBtnText: {
      fontSize: 14,
      fontWeight: '700',
      color: '#FFFFFF',
    },
    /* ── event detail card ── */
    card: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      backgroundColor: t.surface,
      borderTopLeftRadius: 26,
      borderTopRightRadius: 26,
      padding: 24,
      paddingBottom: 40,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: -4 },
      shadowOpacity: t.isDark ? 0.4 : 0.12,
      shadowRadius: 16,
      elevation: 14,
      gap: 10,
    },
    cardHandle: {
      alignSelf: 'center',
      width: 36,
      height: 4,
      borderRadius: 2,
      backgroundColor: t.handleBar,
      marginBottom: 4,
    },
    cardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    cardBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 5,
      paddingHorizontal: 12,
      borderRadius: 50,
    },
    cardBadgeEmoji: { fontSize: 14 },
    cardBadgeText: { fontSize: 13, fontWeight: '700' },
    cardClose: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: t.closeBtnBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cardCloseText: { fontSize: 12, color: t.textSub, fontWeight: '600' },
    cardTitle: {
      fontSize: 20,
      fontWeight: '800',
      color: t.text,
      letterSpacing: -0.3,
    },
    cardLocation: { fontSize: 14, color: t.textSub, fontWeight: '500' },
    cardMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    cardMetaText: { fontSize: 13, color: t.text, fontWeight: '500' },
    cardMetaDot: { fontSize: 13, color: t.textMuted },
    cardDescription: { fontSize: 14, color: t.textSub, lineHeight: 21 },
    /* attendee bar */
    attendeeRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: 2,
    },
    attendeeLabel: { fontSize: 13, color: t.text, fontWeight: '600' },
    attendeePct: { fontSize: 13, fontWeight: '700' },
    attendeeTrack: {
      height: 6,
      backgroundColor: t.border,
      borderRadius: 3,
      overflow: 'hidden',
      marginTop: -4,
    },
    attendeeFill: {
      height: '100%',
      borderRadius: 3,
    },
    cardButton: {
      marginTop: 4,
      paddingVertical: 15,
      borderRadius: 50,
      alignItems: 'center',
    },
    cardButtonLeave: {
      backgroundColor: '#EF4444',
    },
    cardButtonDelete: {
      marginTop: 4,
      paddingVertical: 15,
      borderRadius: 50,
      alignItems: 'center',
      backgroundColor: t.isDark ? '#374151' : '#1F2937',
    },
    cardButtonText: {
      fontSize: 16,
      fontWeight: '700',
      color: '#FFFFFF',
      letterSpacing: 0.2,
    },
    createBtn: {
      backgroundColor: '#0284C7',
    },
    createBtnText: {
      fontSize: 26,
      fontWeight: '300',
      color: '#FFFFFF',
      lineHeight: 30,
    },
  });
}
