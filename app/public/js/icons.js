'use strict';
// The setup pickers and signed-in app use the same local icon set.
(()=>{
  const icons = {
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    share:'<path d="M12 15V2m-4 4 4-4 4 4M7 10H4v11h16V10h-3"/>',
    rotate:'<path d="M20 11a8 8 0 1 0-2 7M20 5v6h-6"/>',
    fit:'<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
    zoom:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10h6m-3-3v6"/>',
    minus:'<path d="M5 12h14"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3.2"/><path class="slash" d="M4 3l16 18"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
    first: '<path d="M6 5v14M18 5l-7 7 7 7"/>',
    last: '<path d="M18 5v14M6 5l7 7-7 7"/>',
    lock: '<rect x="4.5" y="10" width="15" height="11" rx="3"/><path d="M7.5 10V7a4.5 4.5 0 0 1 9 0v3M12 14.5v2"/>',
    logout: '<path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M10 12h11m-5-5 5 5-5 5"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    file: '<path d="M6 3h8l5 5v13H5V3zM14 3v6h5M9 13h6m-6 4h4"/>',
    // Tabler Icons, file-type-pdf. MIT notice below.
    pdf: '<path d="M14 3v4a1 1 0 0 0 1 1h4 M5 12v-7a2 2 0 0 1 2-2h7l5 5v4 M5 18h1.5a1.5 1.5 0 0 0 0-3H5v6 M17 18h2 M20 15h-3v6 M11 15v6h1a2 2 0 0 0 2-2v-2a2 2 0 0 0-2-2h-1"/>',
    trendDown:'<path d="m3 6 6 6 4-4 8 9m0-7v7h-7"/>',
    trendUp:'<path d="m3 17 6-6 4 4 8-9m0 7V6h-7"/>',
    print:'<path d="M6 8V3h12v5M6 17H3V8h18v9h-3M6 13h12v8H6zM17 10.5h1"/>',
    folder: '<path fill="currentColor" fill-opacity=".12" d="M2.5 7.5v-2a2 2 0 0 1 2-2h4.3l2.7 3h8a2 2 0 0 1 2 2v9.8a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2z"/><path d="M3 9h18"/>',
    refresh: '<path d="M20.5 4v6h-6m6 0A8.5 8.5 0 1 0 20 16"/>',
    desktop: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4m-5 0h10"/>',
    music: '<path d="M9 18V5l12-3v13M9 9l12-3"/><ellipse cx="6" cy="18" rx="3" ry="2.6"/><ellipse cx="18" cy="15" rx="3" ry="2.6"/>',
    globe: '<circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4" ry="10"/><path d="M2 12h20"/>',
    home: '<path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 21v-7h6v7"/>',
    list: '<path d="M9 6h12M9 12h12M9 18h12"/><path d="M4 6h.01M4 12h.01M4 18h.01" stroke-width="3"/>',
    groups: '<rect x="3.25" y="3.75" width="17.5" height="6" rx="2"/><rect x="3.25" y="14.25" width="17.5" height="6" rx="2"/><path d="M7 6.75h.15M7 17.25h.15" stroke-width="2.5"/>',
    filter: '<path d="M3 6h18M6 12h12M9.5 18h5"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="m11.4 2-1.3 2.3-2.5.4-2-1.2-2.1 2.1 1.2 2-.4 2.5L2 11.4v1.2l2.3 1.3.4 2.5-1.2 2 2.1 2.1 2-1.2 2.5.4 1.3 2.3h1.2l1.3-2.3 2.5-.4 2 1.2 2.1-2.1-1.2-2 .4-2.5 2.3-1.3v-1.2l-2.3-1.3-.4-2.5 1.2-2-2.1-2.1-2 1.2-2.5-.4L12.6 2z"/>',
    plus: '<path d="M12 4v16M4 12h16"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    cart: '<circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/><path d="M2 3h3l2.4 11.4a2 2 0 0 0 2 1.6h8.4a2 2 0 0 0 2-1.6L21 7H6"/>',
    coffee: '<path d="M3 9h14v5a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6zM17 10h2a3 3 0 1 1-2 6M6 6C8 4 5 4 6 2m4 4c2-2-1-2 0-4m4 4c2-2-1-2 0-4"/>',
    bag: '<path d="M5 8h14l1 13H4L5 8ZM9 9V6a3 3 0 0 1 6 0v3"/>',
    car: '<rect x="4" y="2.5" width="16" height="17" rx="3"/><path d="M4 7h16M4 13h16M7 20v2m10-2v2M8 16.2h.01m7.99 0h.01"/>',
    card: '<rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><path d="M3 9.5h18"/>',
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8Z"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    cloud: '<path d="M6.5 19a4.5 4.5 0 0 1-.6-9A6.5 6.5 0 0 1 18.4 9 5 5 0 0 1 18 19H6.5Z"/>',
    income: '<path d="M19 5 5 19m0-13v13h13"/>',
    incoming: '<path d="M19 5 5 19m0-13v13h13"/>',
    outgoing: '<path d="M5 19 19 5M6 5h13v13"/>',
    wallet: '<path d="M19 8V5a1 1 0 0 0-1.2-1L5 6a2.5 2.5 0 0 0-2 2.5v10A1.5 1.5 0 0 0 4.5 20H20a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H4"/><path d="M16 14h.1" stroke-width="3"/>',
    moon: '<path d="M20.8 14.1A9 9 0 0 1 9.9 3.2 9.1 9.1 0 1 0 20.8 14.1Z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
    paperclip: '<path d="m21 11.5-8.5 8.5a5 5 0 0 1-7-7L14 4.5a3.5 3.5 0 1 1 5 5l-8.5 8.5a2 2 0 0 1-3-3l8-8"/>',
    search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 4 4"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
    download: '<path d="M12 3v12m-4-4 4 4 4-4M4 18v3h16v-3"/>',
    exchange: '<path d="M3 7h17l-4-4m5 14H4l4 4M20 7l-4 4M4 17l4-4"/>',
    upload: '<path d="M12 15V3m-4 4 4-4 4 4M4 18v3h16v-3"/>',
    restore: '<path d="M3 4v6h6M3.4 10a9 9 0 1 1 1.2 7M12 7v5l3 2"/>',
    delete: '<path d="M3 6h18M9 6V3h6v3M5 6l1 13a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-13M10 10v7m4-7v7"/>',
    expand: '<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>',
    key: '<circle cx="16" cy="8" r="5"/><path d="M12.5 11.5 3 21h5v-3h3v-3l2-2"/>',
    shield: '<path d="m12 3 8 3v6q0 6-8 10-8-4-8-10V6Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    edit: '<path d="m4 16 11-11a2.8 2.8 0 0 1 4 4L8 20H4v-4ZM13 7l4 4"/>',
    dining: '<path d="M4 3v5a3 3 0 0 0 6 0V3M7 3v18M19 3c-3 1-5 5-5 10h5m0-10v18"/>',
    auto: '<path d="m4 10 1.8-5a2 2 0 0 1 1.9-1.3h8.6A2 2 0 0 1 18.2 5l1.8 5M3 9l1 1m17-1-1 1M5 18v2m14-2v2M6.5 14h2m7 0h2"/><rect x="2.5" y="10" width="19" height="8" rx="2.5"/>',
    plane: '<path d="M21 3q-1.5-1.5-4 1l-4 4-8-2-2 2 7 4-4 5-3-.5L2 18l3 1 1 3 1.5-1-.5-3 5-4 4 7 2-2-2-8 4-4q2.5-2.5 1-4Z"/>',
    fuel: '<rect x="4" y="3" width="11" height="18" rx="2"/><path d="M2 21h15M4 10h11m0 3h1.5a2 2 0 0 1 2 2v2.5a1.5 1.5 0 0 0 3 0V8L18 4.5M19 6v2a2 2 0 0 0 2 2"/>',
    suitcase: '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M8 6v14m8-14v14M7 20v1.5M17 20v1.5"/>',
    bolt: '<path d="M14 2 4 14h7l-1 8 10-12h-7z"/>',
    water: '<path d="M12 2c-1 3-7 8-7 13a7 7 0 0 0 14 0c0-5-6-10-7-13ZM8.5 15a3.5 3.5 0 0 0 2.5 3.4"/>',
    wifi: '<path d="M2 8a15.5 15.5 0 0 1 20 0M5.2 11.6a10.5 10.5 0 0 1 13.6 0M8.5 15a5.5 5.5 0 0 1 7 0"/><circle cx="12" cy="19" r="1" fill="currentColor"/>',
    phone: '<rect x="5.5" y="2" width="13" height="20" rx="3"/><path d="M10 5h4m-3 14h2"/>',
    tools: '<path d="M21 7a6 6 0 0 1-7.6 7.3L6.7 21a2.6 2.6 0 1 1-3.7-3.7l6.7-6.7A6 6 0 0 1 17 3l-4 4 4 4Z"/>',
    briefcase: '<rect x="2.5" y="6.5" width="19" height="14" rx="2.5"/><path d="M8.5 6V5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v1M3 11q9 4 18 0M12 12v3"/>',
    book: '<path d="M12 6Q8 3 2 4.5V19q6-1.5 10 1.5 4-3 10-1.5V4.5Q16 3 12 6v14"/>',
    cap: '<path d="m2 9 10-5 10 5-10 5zM6 11v6q6 4 12 0v-6m4-2v7"/>',
    baby: '<path d="M20 10a8.2 8.2 0 0 0-16 0 2.4 2.4 0 0 0 0 4 8.3 8.3 0 0 0 16 0 2.4 2.4 0 0 0 0-4ZM14 4a2.5 2.5 0 1 1-4 2m-1 6h.1m5.8 0h.1m-5 3.5q2 1.7 4 0"/>',
    paw: '<ellipse cx="8.8" cy="5.7" rx="1.8" ry="2.6"/><ellipse cx="15.2" cy="5.7" rx="1.8" ry="2.6"/><ellipse cx="4" cy="10.8" rx="1.6" ry="2.2"/><ellipse cx="20" cy="10.8" rx="1.6" ry="2.2"/><path d="M12 11c-2 0-3 1.5-5.2 4.6C4 20 7 22 10 20.5a5 5 0 0 1 4 0c3 1.5 6-.5 3.2-4.9C15 12.5 14 11 12 11Z"/>',
    gift: '<rect x="2.5" y="8" width="19" height="4" rx="1"/><path d="M4.5 12v8a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-8M12 8v13M12 8C3 9 4 2.5 7.5 3 10 3 12 8 12 8Zm0 0c9 1 8-5.5 4.5-5C14 3 12 8 12 8Z"/>',
    gym: '<rect x="3.5" y="6" width="4" height="12" rx="1.5"/><rect x="16.5" y="6" width="4" height="12" rx="1.5"/><path d="M7.5 12h9M1.5 10v4m21-4v4"/>',
    ticket: '<path d="M3 5h18v4a3 3 0 0 0 0 6v4H3v-4a3 3 0 0 0 0-6zM15 5v2m0 4v2m0 4v2"/>',
    gamepad: '<path d="M8 6h8q4 0 5 5l1 5q0 5-4 2l-3-3H9l-3 3q-4 3-4-2l1-5q1-5 5-5ZM6 11h4m-2-2v4m7-1h.1m2.4-2h.1"/>',
    shirt: '<path d="M9 3a3 3 0 0 0 6 0l7 4-3 5-2-1v10H7V11l-2 1-3-5z"/>',
    scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="m8.2 8.2 12 12M8.2 15.8l12-12"/>',
    bank: '<path d="m2 9 10-6 10 6zM3 21h18M5 18v-6m4.7 6v-6m4.6 6v-6m4.7 6v-6"/>',
    savings: '<path d="M5 8q3-5 10-3l4-2v5l1 2h2v5h-3l-2 3v3h-3v-2H9v2H6v-3q-5-5-1-10ZM4 11q-3 0-2-3m7 0h4m3 3h.1"/>',
    tag: '<path d="M3 5a2 2 0 0 1 2-2h7l9 9a2 2 0 0 1 0 3l-6 6a2 2 0 0 1-3 0l-9-9Z"/><circle cx="8" cy="8" r="1.5"/>',
  };
  window.CentletCloud.icon = (name, extra = '') => `<svg class="icon ${extra}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${Object.hasOwn(icons,name)?icons[name]:icons.more}</svg>`;
  function iconButton(style,glyph,label,{className='',...attributes}={},leading=''){
    const button=document.createElement('button');
    button.type='button';
    button.className=(style+' '+className).trim();
    button.title=label;
    button.setAttribute('aria-label',label);
    for(const [key,value] of Object.entries(attributes))button.setAttribute(key,value);
    const svg=window.CentletCloud.icon(glyph);
    button.innerHTML=leading?leading+'<span class="action-glyph">'+svg+'</span>':svg;
    return button.outerHTML;
  }
  window.CentletCloud.glassButton = (...args)=>iconButton('icon-button glass-action',...args);
  // Categories keep their full row as a single hit target and keyboard stop.
  window.CentletCloud.settingsAction = (glyph,label,attributes,leading)=>
    iconButton(leading?'':'btn action-glyph',glyph,label,attributes,leading);
})();

/*! Tabler Icons (file-type-pdf) | https://tabler.io/icons/icon/file-type-pdf
 * MIT License
 * Copyright (c) 2020-2026 Paweł Kuna
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
