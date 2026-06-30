const mainProducts = [
  {
    name: "tire",
    sku: "SEA-001",
    category: "tire",
    stock: 50,
    reorder: 10,
    supplier: "Main Stock",
    cost: 150,
    sellingPrice: 150,
    location: "Main Inventory",
  },
  {
    name: "Tube 250x17",
    sku: "TUB-25017",
    category: "Tube",
    stock: 50,
    reorder: 10,
    supplier: "Main Stock",
    cost: 200,
    sellingPrice: 200,
    location: "Main Inventory",
  },
  {
    name: "Tube 300x17",
    sku: "TUB-30017",
    category: "Tube",
    stock: 50,
    reorder: 10,
    supplier: "Main Stock",
    cost: 200,
    sellingPrice: 200,
    location: "Main Inventory",
  },
];

const defaultInventories = [
  {
    id: "main",
    name: "Main Inventory",
    type: "Main",
    owner: "Main Branch",
    location: "Primary Warehouse",
    products: mainProducts,
  },
  {
    id: "shop-1",
    name: "Shop Inventory",
    type: "Shop",
    owner: "Shop",
    location: "Selling Area",
    products: [],
  },
];

const defaultTransferHistory = [];

const savedState = JSON.parse(localStorage.getItem("inventoryDashboardState") || "null");
const currentDataVersion = "sealant-tube-v2";
const databaseEnabled = window.location.protocol !== "file:";
let inventories =
  savedState?.version === currentDataVersion ? savedState.inventories : defaultInventories;
let transferHistory =
  savedState?.version === currentDataVersion ? savedState.transferHistory : defaultTransferHistory;

let activeScreen = "dashboard";
let activeCategory = "All";
let productCategory = "All";
let activeInventoryId = "main";
let editingProduct = null;
let editingInventory = null;

const rows = document.querySelector("#inventoryRows");
const productRows = document.querySelector("#productRows");
const searchInput = document.querySelector("#globalSearch");
const dashboardCategoryButtons = document.querySelectorAll(
  ".inventory-panel .filter-button:not(.product-filter)",
);
const productCategoryButtons = document.querySelectorAll(".product-filter");
const totalItems = document.querySelector("#totalItems");
const stockValue = document.querySelector("#stockValue");
const lowStock = document.querySelector("#lowStock");
const restockList = document.querySelector("#restockList");
const chart = document.querySelector("#stockChart");
const modal = document.querySelector("#itemModal");
const inventoryModal = document.querySelector("#inventoryModal");
const transferModal = document.querySelector("#transferModal");
const inventoryCards = document.querySelector("#inventoryCards");
const historyList = document.querySelector("#historyList");
const expectedIncome = document.querySelector("#expectedIncome");
const activeInventoryName = document.querySelector("#activeInventoryName");
const activeInventoryMeta = document.querySelector("#activeInventoryMeta");
const screenTitle = document.querySelector("#screenTitle");
const navItems = document.querySelectorAll("[data-screen]");
const transferProduct = document.querySelector("#transferProduct");
const transferDestination = document.querySelector("#transferDestination");
const transferQty = document.querySelector("#transferQty");
const transferPrice = document.querySelector("#transferPrice");
const transferPreview = document.querySelector("#transferPreview");
const itemName = document.querySelector("#itemName");
const itemSku = document.querySelector("#itemSku");
const itemCategory = document.querySelector("#itemCategory");
const itemSupplier = document.querySelector("#itemSupplier");
const itemStock = document.querySelector("#itemStock");
const itemReorder = document.querySelector("#itemReorder");
const itemCost = document.querySelector("#itemCost");
const inventoryNameInput = document.querySelector("#inventoryName");
const inventoryType = document.querySelector("#inventoryType");
const inventoryLocation = document.querySelector("#inventoryLocation");
const inventoryOwner = document.querySelector("#inventoryOwner");
const editInventoryButton = document.querySelector("#editInventory");
const deleteInventoryButton = document.querySelector("#deleteInventory");
const itemModalTitle = itemModal.querySelector("h2");
const inventoryModalTitle = inventoryModal.querySelector("h2");

const formatter = new Intl.NumberFormat("en-PH");

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;",
    };

    return entities[character];
  });
}

function getAllProducts() {
  return inventories.flatMap((inventory) =>
    inventory.products.map((product) => ({
      ...product,
      inventoryId: inventory.id,
      inventoryName: inventory.name,
    })),
  );
}

function getActiveInventory() {
  return inventories.find((inventory) => inventory.id === activeInventoryId) || inventories[0];
}

function getMainInventory() {
  return inventories.find((inventory) => inventory.id === "main");
}

function saveState() {
  if (databaseEnabled) {
    return;
  }

  localStorage.setItem(
    "inventoryDashboardState",
    JSON.stringify({
      inventories,
      transferHistory,
      version: currentDataVersion,
    }),
  );
}

async function apiRequest(path, options = {}) {
  if (!databaseEnabled) {
    return null;
  }

  const response = await fetch(path, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  const payload = await response.json();

  if (!response.ok) {
    throw new Error(payload.error || "Database request failed.");
  }

  return payload;
}

function applyServerState(state) {
  if (!state) {
    return;
  }

  inventories = state.inventories;
  transferHistory = state.transferHistory;

  if (!getActiveInventory()) {
    activeInventoryId = "main";
  }
}

async function refreshFromDatabase() {
  const state = await apiRequest("/api/state");
  applyServerState(state);
  renderAll();
}

function getStatus(item) {
  if (item.stock <= Math.max(3, Math.floor(item.reorder * 0.55))) {
    return { label: "Critical", className: "critical", color: "#d92d20" };
  }

  if (item.stock <= item.reorder) {
    return { label: "Low", className: "low", color: "#c27a10" };
  }

  return { label: "Healthy", className: "good", color: "#188450" };
}

function productMatchesSearch(item, query) {
  return [item.name, item.sku, item.category, item.supplier, item.location, item.inventoryName]
    .join(" ")
    .toLowerCase()
    .includes(query);
}

function getFilteredDashboardProducts() {
  const query = searchInput.value.trim().toLowerCase();

  return getAllProducts().filter((item) => {
    const categoryMatch = activeCategory === "All" || item.category === activeCategory;
    return categoryMatch && productMatchesSearch(item, query);
  });
}

function getFilteredActiveProducts() {
  const query = searchInput.value.trim().toLowerCase();
  const activeInventory = getActiveInventory();

  return activeInventory.products
    .map((product) => ({
      ...product,
      inventoryId: activeInventory.id,
      inventoryName: activeInventory.name,
    }))
    .filter((item) => {
      const categoryMatch = productCategory === "All" || item.category === productCategory;
      return categoryMatch && productMatchesSearch(item, query);
    });
}

function productRowTemplate(item, includeInventory) {
  const status = getStatus(item);
  const level = Math.min(100, Math.round((item.stock / (item.reorder * 2.4)) * 100));
  const subtitle = includeInventory ? item.inventoryName : item.location;

  return `
    <tr>
      <td>
        <div class="item-name">
          <strong>${escapeHtml(item.name)}</strong>
          <span>${escapeHtml(subtitle)}</span>
        </div>
      </td>
      <td>${escapeHtml(item.sku)}</td>
      <td>${escapeHtml(item.category)}</td>
      <td>
        <div class="stock-meter">
          <strong>${formatter.format(item.stock)} units</strong>
          <span class="meter-track">
            <span class="meter-fill" style="--stock-level: ${level}%; --meter-color: ${status.color};"></span>
          </span>
        </div>
      </td>
      <td>${includeInventory ? `${item.reorder} units` : `P${formatter.format(item.cost)}`}</td>
      <td>${includeInventory ? escapeHtml(item.supplier) : `P${formatter.format(item.sellingPrice || item.cost)}`}</td>
      ${includeInventory ? "" : `<td>${escapeHtml(item.supplier)}</td>`}
      <td><span class="status ${status.className}">${status.label}</span></td>
      <td class="action-cell">
        <button class="ghost-button" type="button" data-action="edit-product" data-inventory-id="${escapeHtml(item.inventoryId)}" data-sku="${escapeHtml(item.sku)}">Edit</button>
        <button class="ghost-button danger-button" type="button" data-action="delete-product" data-inventory-id="${escapeHtml(item.inventoryId)}" data-sku="${escapeHtml(item.sku)}">Delete</button>
      </td>
    </tr>
  `;
}

function findProduct(inventoryId, sku) {
  const inventory = inventories.find((inventory) => inventory.id === inventoryId);
  return inventory?.products.find((product) => product.sku === sku);
}

function openProductModal(product, inventoryId) {
  editingProduct = product ? { inventoryId, sku: product.sku } : null;
  itemModalTitle.textContent = product ? "Edit inventory item" : "Add inventory item";
  itemName.value = product?.name || "";
  itemSku.value = product?.sku || "";
  itemCategory.value = product?.category || "Sealant";
  itemSupplier.value = product?.supplier || "";
  itemStock.value = product?.stock ?? 0;
  itemReorder.value = product?.reorder ?? 1;
  itemCost.value = product?.cost ?? 0;
  modal.showModal();
}

function openInventoryModal(inventory) {
  editingInventory = inventory ? inventory.id : null;
  inventoryModalTitle.textContent = inventory ? "Edit inventory" : "Add inventory";
  inventoryNameInput.value = inventory?.name || "";
  inventoryType.value = inventory?.type || "Supplier";
  inventoryLocation.value = inventory?.location || "";
  inventoryOwner.value = inventory?.owner || "";
  inventoryModal.showModal();
}

function deleteProductRow(inventoryId, sku) {
  const inventory = inventories.find((inventory) => inventory.id === inventoryId);
  if (!inventory) return;
  const index = inventory.products.findIndex((product) => product.sku === sku);
  if (index === -1) return;

  if (databaseEnabled) {
    return apiRequest("/api/products/delete", {
      method: "POST",
      body: JSON.stringify({ inventoryId, sku }),
    });
  }

  inventory.products.splice(index, 1);
  saveState();
  renderAll();
}

function handleProductAction(event) {
  const button = event.target.closest("button[data-action]");
  if (!button) return;

  const action = button.dataset.action;
  const inventoryId = button.dataset.inventoryId;
  const sku = button.dataset.sku;
  const product = findProduct(inventoryId, sku);

  if (action === "edit-product") {
    if (product) {
      openProductModal(product, inventoryId);
    }
    return;
  }

  if (action === "delete-product") {
    if (!confirm("Delete this product?")) return;
    if (databaseEnabled) {
      deleteProductRow(inventoryId, sku)
        .then((state) => {
          if (state) {
            applyServerState(state);
          }
          renderAll();
        })
        .catch((error) => alert(error.message));
      return;
    }

    deleteProductRow(inventoryId, sku);
    return;
  }
}

function renderRows() {
  rows.innerHTML = getFilteredDashboardProducts()
    .map((item) => productRowTemplate(item, true))
    .join("");
}

function renderProductRows() {
  productRows.innerHTML = getFilteredActiveProducts()
    .map((item) => productRowTemplate(item, false))
    .join("");
}

function renderSummary() {
  const products = getAllProducts();
  const totalUnits = products.reduce((sum, item) => sum + item.stock, 0);
  const totalValue = products.reduce((sum, item) => sum + item.stock * item.cost, 0);
  const lowCount = products.filter((item) => item.stock <= item.reorder).length;

  totalItems.textContent = formatter.format(totalUnits);
  stockValue.textContent = `P${formatter.format(totalValue)}`;
  lowStock.textContent = lowCount;
}

function renderRestockList() {
  const items = getAllProducts()
    .filter((item) => item.stock <= item.reorder)
    .sort((a, b) => a.stock / a.reorder - b.stock / b.reorder)
    .slice(0, 4);

  restockList.innerHTML = items
    .map(
      (item) => `
        <article class="restock-item">
          <div>
            <strong>${escapeHtml(item.name)}</strong>
            <span>${escapeHtml(item.inventoryName)}</span>
          </div>
          <div>
            <strong>${item.stock}/${item.reorder}</strong>
            <span>Stock</span>
          </div>
        </article>
      `,
    )
    .join("");
}

function renderChart() {
  const days = [
    { day: "Mon", value: 76 },
    { day: "Tue", value: 112 },
    { day: "Wed", value: 94 },
    { day: "Thu", value: 138 },
    { day: "Fri", value: 121 },
    { day: "Sat", value: 86 },
    { day: "Sun", value: 104 },
  ];
  const max = Math.max(...days.map((entry) => entry.value));

  chart.innerHTML = days
    .map(
      (entry) => `
        <div class="chart-bar" title="${entry.value} movements" style="height: ${(entry.value / max) * 100}%">
          <span>${entry.day}</span>
        </div>
      `,
    )
    .join("");
}

function renderInventoryCards() {
  inventoryCards.innerHTML = inventories
    .map((inventory) => {
      const totalUnits = inventory.products.reduce((sum, product) => sum + product.stock, 0);
      const lowCount = inventory.products.filter((product) => product.stock <= product.reorder).length;
      const activeClass = inventory.id === activeInventoryId ? " active" : "";

      return `
        <button class="inventory-card${activeClass}" data-inventory-id="${inventory.id}" type="button">
          <div>
            <strong>${escapeHtml(inventory.name)}</strong>
            <span>${escapeHtml(inventory.owner)} - ${escapeHtml(inventory.location)}</span>
          </div>
          <div class="inventory-card-footer">
            <span class="inventory-tag">${escapeHtml(inventory.type)}</span>
            <span>${formatter.format(totalUnits)} units</span>
          </div>
          <span>${lowCount} low stock item${lowCount === 1 ? "" : "s"}</span>
        </button>
      `;
    })
    .join("");

  document.querySelectorAll(".inventory-card").forEach((card) => {
    card.addEventListener("click", () => {
      activeInventoryId = card.dataset.inventoryId;
      renderProductsScreen();
    });
  });
}

function renderHistory() {
  const totalExpectedIncome = transferHistory.reduce((sum, entry) => sum + entry.expectedIncome, 0);
  expectedIncome.textContent = `P${formatter.format(totalExpectedIncome)}`;

  if (transferHistory.length === 0) {
    historyList.innerHTML = `
      <article class="history-item">
        <strong>No transfer history yet</strong>
        <p>Transfers from Main Inventory to a shop or another inventory will appear here.</p>
      </article>
    `;
    return;
  }

  historyList.innerHTML = transferHistory
    .map(
      (entry) => `
        <article class="history-item">
          <span>${escapeHtml(entry.time)}</span>
          <strong>${escapeHtml(entry.productName)}</strong>
          <p>${entry.quantity} units moved from Main Inventory to ${escapeHtml(entry.destinationName)}.</p>
          <div class="history-money">
            <span>Expected income: P${formatter.format(entry.expectedIncome)}</span>
            <span>Expected profit: P${formatter.format(entry.expectedProfit)}</span>
          </div>
        </article>
      `,
    )
    .join("");
}

function renderTransferOptions() {
  const mainInventory = getMainInventory();
  const destinations = inventories.filter((inventory) => inventory.id !== "main");

  transferProduct.innerHTML = mainInventory.products
    .filter((product) => product.stock > 0)
    .map(
      (product) => `
        <option value="${escapeHtml(product.sku)}" data-price="${product.sellingPrice || product.cost}">
          ${escapeHtml(product.name)} - ${product.stock} units available
        </option>
      `,
    )
    .join("");

  transferDestination.innerHTML = destinations
    .map(
      (inventory) => `
        <option value="${escapeHtml(inventory.id)}">
          ${escapeHtml(inventory.name)} (${escapeHtml(inventory.type)})
        </option>
      `,
    )
    .join("");

  const selectedProduct = getSelectedTransferProduct();
  transferQty.max = selectedProduct?.stock || 1;
  transferPrice.value = selectedProduct?.sellingPrice || selectedProduct?.cost || 0;
  updateTransferPreview();
}

function getSelectedTransferProduct() {
  const mainInventory = getMainInventory();
  return mainInventory.products.find((product) => product.sku === transferProduct.value);
}

function updateTransferPreview() {
  const product = getSelectedTransferProduct();
  const quantity = Number(transferQty.value) || 0;
  const sellingPrice = Number(transferPrice.value) || 0;
  const expectedIncomeValue = quantity * sellingPrice;
  const expectedProfitValue = product ? quantity * (sellingPrice - product.cost) : 0;

  transferPreview.textContent = `Expected income: P${formatter.format(expectedIncomeValue)} | Expected profit: P${formatter.format(expectedProfitValue)}`;
}

function renderProductsScreen() {
  const activeInventory = getActiveInventory();
  const totalUnits = activeInventory.products.reduce((sum, product) => sum + product.stock, 0);

  activeInventoryName.textContent = activeInventory.name;
  activeInventoryMeta.textContent = `${activeInventory.type} inventory - ${formatter.format(totalUnits)} units - ${activeInventory.location}`;

  renderInventoryCards();
  renderProductRows();
  renderHistory();
  renderTransferOptions();
}

function renderDashboard() {
  renderRows();
  renderSummary();
  renderRestockList();
  renderChart();
}

function renderAll() {
  renderDashboard();
  renderProductsScreen();
}

function setScreen(screen) {
  activeScreen = screen;
  document.querySelectorAll(".screen-view").forEach((view) => view.classList.remove("active"));
  document.querySelector(`#${screen}Screen`).classList.add("active");

  navItems.forEach((item) => {
    item.classList.toggle("active", item.dataset.screen === screen);
  });

  screenTitle.textContent = screen === "products" ? "Products" : "Dashboard";
  searchInput.placeholder =
    screen === "products" ? "Search product, SKU, supplier" : "Search item, SKU, supplier";

  renderAll();
}

navItems.forEach((item) => {
  item.addEventListener("click", (event) => {
    event.preventDefault();
    setScreen(item.dataset.screen);
  });
});

dashboardCategoryButtons.forEach((button) => {
  button.addEventListener("click", () => {
    dashboardCategoryButtons.forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    activeCategory = button.dataset.category;
    renderRows();
  });
});

productCategoryButtons.forEach((button) => {
  button.addEventListener("click", () => {
    productCategoryButtons.forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    productCategory = button.dataset.category;
    renderProductRows();
  });
});

searchInput.addEventListener("input", () => {
  if (activeScreen === "products") {
    renderProductRows();
    return;
  }

  renderRows();
});

document.querySelector("#openAddItem").addEventListener("click", () => {
  openProductModal(null, activeInventoryId);
});

document.querySelector("#openAddInventory").addEventListener("click", () => {
  openInventoryModal(null);
});

document.querySelector("#editInventory").addEventListener("click", () => {
  if (activeInventoryId === "main") {
    alert("Main inventory cannot be edited here.");
    return;
  }
  const inventory = getActiveInventory();
  openInventoryModal(inventory);
});

document.querySelector("#deleteInventory").addEventListener("click", async () => {
  if (activeInventoryId === "main") {
    alert("Main inventory cannot be deleted.");
    return;
  }

  if (!confirm("Delete this inventory and its products?")) return;

  const inventoryId = activeInventoryId;
  const inventoryIndex = inventories.findIndex((inventory) => inventory.id === inventoryId);
  if (inventoryIndex === -1) return;

  if (databaseEnabled) {
    try {
      const state = await apiRequest("/api/inventories/delete", {
        method: "POST",
        body: JSON.stringify({ id: inventoryId }),
      });
      applyServerState(state);
      activeInventoryId = "main";
      setScreen("products");
      return;
    } catch (error) {
      alert(error.message);
      return;
    }
  }

  inventories.splice(inventoryIndex, 1);
  activeInventoryId = "main";
  saveState();
  setScreen("products");
});

document.querySelector("#openTransfer").addEventListener("click", () => {
  if (inventories.length < 2) {
    inventoryModal.showModal();
    return;
  }

  renderTransferOptions();
  transferModal.showModal();
});

transferProduct.addEventListener("change", renderTransferOptions);
transferQty.addEventListener("input", updateTransferPreview);
transferPrice.addEventListener("input", updateTransferPreview);

rows.addEventListener("click", handleProductAction);
productRows.addEventListener("click", handleProductAction);

document.querySelector("#saveItem").addEventListener("click", async (event) => {
  event.preventDefault();

  const form = event.target.closest("form");

  if (!form.checkValidity()) {
    form.reportValidity();
    return;
  }

  const inventoryId = editingProduct?.inventoryId || activeInventoryId;
  const inventory = inventories.find((inventory) => inventory.id === inventoryId);
  if (!inventory) return;

  const newProduct = {
    inventoryId,
    name: itemName.value,
    sku: itemSku.value,
    category: itemCategory.value,
    supplier: itemSupplier.value,
    stock: Number(itemStock.value),
    reorder: Number(itemReorder.value),
    cost: Number(itemCost.value),
    sellingPrice: Number(itemCost.value),
    location: inventory.id === "main" ? "New Receiving" : inventory.location,
  };

  try {
    if (editingProduct) {
      const state = await apiRequest("/api/products/update", {
        method: "POST",
        body: JSON.stringify({
          inventoryId,
          originalSku: editingProduct.sku,
          ...newProduct,
        }),
      });

      if (state) {
        applyServerState(state);
      } else {
        const existingIndex = inventory.products.findIndex((product) => product.sku === editingProduct.sku);
        if (existingIndex !== -1) {
          inventory.products.splice(existingIndex, 1, newProduct);
        }
        saveState();
      }
    } else {
      const state = await apiRequest("/api/products", {
        method: "POST",
        body: JSON.stringify(newProduct),
      });

      if (state) {
        applyServerState(state);
      } else {
        inventory.products.unshift(newProduct);
        saveState();
      }
    }
  } catch (error) {
    alert(error.message);
    return;
  }

  editingProduct = null;
  form.reset();
  modal.close();
  renderAll();
});

document.querySelector("#saveInventory").addEventListener("click", async (event) => {
  event.preventDefault();

  const form = event.target.closest("form");

  if (!form.checkValidity()) {
    form.reportValidity();
    return;
  }

  const inventoryData = {
    name: inventoryNameInput.value,
    type: inventoryType.value,
    location: inventoryLocation.value,
    owner: inventoryOwner.value,
  };

  try {
    if (editingInventory) {
      const state = await apiRequest("/api/inventories/update", {
        method: "POST",
        body: JSON.stringify({ id: editingInventory, ...inventoryData }),
      });

      if (state) {
        applyServerState(state);
      } else {
        const inventory = inventories.find((item) => item.id === editingInventory);
        if (inventory) {
          Object.assign(inventory, inventoryData);
          inventory.products.forEach((product) => {
            product.location = inventory.location;
          });
        }
        saveState();
      }

      activeInventoryId = editingInventory;
    } else {
      const inventory = {
        id: `inventory-${Date.now()}`,
        ...inventoryData,
        products: [],
      };

      const state = await apiRequest("/api/inventories", {
        method: "POST",
        body: JSON.stringify(inventory),
      });

      if (state) {
        applyServerState(state);
      } else {
        inventories.push(inventory);
        saveState();
      }

      activeInventoryId = inventory.id;
    }
  } catch (error) {
    alert(error.message);
    return;
  }

  editingInventory = null;
  form.reset();
  inventoryModal.close();
  setScreen("products");
});

document.querySelector("#saveTransfer").addEventListener("click", async (event) => {
  event.preventDefault();

  const form = event.target.closest("form");

  if (!form.checkValidity()) {
    form.reportValidity();
    return;
  }

  const mainInventory = getMainInventory();
  const product = getSelectedTransferProduct();
  const destination = inventories.find((inventory) => inventory.id === transferDestination.value);
  const quantity = Number(transferQty.value);
  const sellingPrice = Number(transferPrice.value);

  if (!product || !destination || quantity < 1 || quantity > product.stock) {
    transferQty.setCustomValidity(`Quantity must be 1 to ${product?.stock || 0}.`);
    transferQty.reportValidity();
    transferQty.setCustomValidity("");
    return;
  }

  if (databaseEnabled) {
    try {
      const state = await apiRequest("/api/transfers", {
        method: "POST",
        body: JSON.stringify({
          sku: product.sku,
          destinationId: destination.id,
          quantity,
          sellingPrice,
        }),
      });

      applyServerState(state);
      activeInventoryId = destination.id;
      form.reset();
      transferModal.close();
      setScreen("products");
      return;
    } catch (error) {
      alert(error.message);
      return;
    }
  }

  product.stock -= quantity;

  const destinationProduct = destination.products.find((item) => item.sku === product.sku);

  if (destinationProduct) {
    destinationProduct.stock += quantity;
    destinationProduct.sellingPrice = sellingPrice;
  } else {
    destination.products.unshift({
      ...product,
      stock: quantity,
      sellingPrice,
      location: destination.location,
    });
  }

  const expectedIncomeValue = quantity * sellingPrice;
  const expectedProfitValue = quantity * (sellingPrice - product.cost);

  transferHistory.unshift({
    productName: product.name,
    sku: product.sku,
    quantity,
    cost: product.cost,
    sellingPrice,
    expectedIncome: expectedIncomeValue,
    expectedProfit: expectedProfitValue,
    destinationName: destination.name,
    time: new Intl.DateTimeFormat("en-PH", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(new Date()),
  });

  activeInventoryId = destination.id;
  saveState();
  form.reset();
  transferModal.close();
  setScreen("products");
});

async function initApp() {
  if (databaseEnabled) {
    try {
      await refreshFromDatabase();
      return;
    } catch (error) {
      alert(`Database connection failed: ${error.message}`);
    }
  }

  renderAll();
}

initApp();
